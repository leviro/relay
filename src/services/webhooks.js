/**
 * Outbound webhooks: subscriptions, dispatch and delivery.
 *
 * Dispatch (`emitWebhookEvent`) is called from wherever the event happens —
 * mostly the worker — and does the cheap half inline: find the endpoints
 * subscribed to this event and enqueue one job each. The expensive half (DNS,
 * TLS, a stranger's server taking eight seconds to answer) happens on the
 * webhook worker, so a slow receiver can never stall a send.
 *
 * Emitting is fire-and-forget by construction. A webhook is a notification
 * about something that already happened; if the enqueue fails, the message was
 * still sent, and letting that failure propagate would turn somebody else's
 * broken integration into a failed WhatsApp job.
 */

import crypto from "node:crypto";
import { v4 as uuidv4 } from "uuid";
import { WEBHOOK_HEADERS } from "../events/webhookEvents.js";
import { createLogger } from "../lib/logger.js";
import { decryptSecret, encryptSecret } from "../lib/secretCrypto.js";
import {
  assertPublicDestination,
  MAX_RESPONSE_BYTES,
} from "../lib/ssrfGuard.js";
import { Webhook } from "../models/Webhook.js";

const logger = createLogger("webhooks");

/** scrypt salt for webhook secrets — distinct from the backup credential store. */
const SECRET_PURPOSE = "webhook-secret";

/** A receiver that takes longer than this is treated as down. */
const DELIVERY_TIMEOUT_MS = 10_000;

/**
 * After this many failed deliveries in a row the endpoint is switched off.
 * A URL that has been dead for two dozen attempts is not coming back inside
 * this queue's retry budget, and continuing to try turns every event into
 * backlog.
 */
const FAILURE_LIMIT = 20;

/**
 * @param {string} secret
 * @returns {string} the four-and-four preview stored alongside the ciphertext
 */
export function secretHint(secret) {
  const value = String(secret ?? "");
  if (value.length <= 8) return "*".repeat(value.length);
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

/**
 * Generate a signing secret. Hex rather than base64 so it survives being pasted
 * into a shell, a YAML file or an environment variable unquoted.
 */
export function generateWebhookSecret() {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * @param {string} secret
 * @returns {{secret: string, secretHint: string}} fields to persist
 */
export function encodeSecret(secret) {
  return {
    secret: encryptSecret(secret, SECRET_PURPOSE),
    secretHint: secretHint(secret),
  };
}

/**
 * The canonical signed string, defined in one place because the sender and
 * every receiver have to agree on it byte for byte.
 *
 * The timestamp is inside the signature, not merely beside it: without that a
 * captured body could be replayed forever, since the signature over the body
 * alone stays valid for as long as the secret does.
 *
 * @param {string} timestamp seconds since the epoch, as sent in the header
 * @param {string} body the exact JSON string that will be transmitted
 * @param {string} secret
 * @returns {string} `sha256=<hex>`
 */
export function signPayload(timestamp, body, secret) {
  const mac = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest("hex");
  return `sha256=${mac}`;
}

/**
 * Notify every endpoint subscribed to `event`.
 *
 * @param {string} event a `WEBHOOK_EVENTS` value
 * @param {object} payload flat, serializable data — no Mongoose documents
 * @returns {Promise<number>} how many deliveries were queued
 */
export async function emitWebhookEvent(event, payload) {
  try {
    const subscribers = await Webhook.find(
      { enabled: true, events: event },
      { _id: 1 },
    ).lean();
    if (subscribers.length === 0) return 0;

    const occurredAt = new Date().toISOString();
    const { addWebhookDelivery } = await import("../queues/webhookQueue.js");
    await Promise.all(
      subscribers.map((subscriber) =>
        addWebhookDelivery({
          webhookId: String(subscriber._id),
          event,
          deliveryId: uuidv4(),
          payload,
          occurredAt,
        }),
      ),
    );
    return subscribers.length;
  } catch (error) {
    // Never rethrow: the caller has already done the real work, and a webhook
    // is a notification about it.
    logger.error({ err: error, event }, "Failed to dispatch webhook event");
    return 0;
  }
}

/**
 * Deliver one queued event. Throws on failure so BullMQ retries.
 *
 * @param {{webhookId: string, event: string, deliveryId: string,
 *   payload: object, occurredAt: string}} delivery
 * @param {{attempt?: number, lastAttempt?: boolean}} [context]
 */
export async function deliverWebhook(delivery, context = {}) {
  const webhook = await Webhook.findById(delivery.webhookId)
    .select("+secret")
    .lean();
  if (!webhook) return { skipped: "webhook deleted" };
  if (!webhook.enabled) return { skipped: "webhook disabled" };

  // Re-checked on every attempt, not only when the URL was saved: DNS for a
  // host that was public yesterday can point at 127.0.0.1 today.
  await assertPublicDestination(webhook.url);

  const body = JSON.stringify({
    event: delivery.event,
    deliveryId: delivery.deliveryId,
    occurredAt: delivery.occurredAt,
    data: delivery.payload,
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const secret = webhook.secret
    ? decryptSecret(webhook.secret, SECRET_PURPOSE)
    : "";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);

  try {
    const response = await fetch(webhook.url, {
      method: "POST",
      // A redirect is never followed: this URL passed the private-address
      // check, and a 302 to somewhere that would not have is exactly the
      // bypass the check exists to stop.
      redirect: "manual",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "wa-scheduler-webhooks/1",
        [WEBHOOK_HEADERS.EVENT]: delivery.event,
        [WEBHOOK_HEADERS.DELIVERY]: delivery.deliveryId,
        [WEBHOOK_HEADERS.TIMESTAMP]: timestamp,
        ...(secret
          ? {
              [WEBHOOK_HEADERS.SIGNATURE]: signPayload(timestamp, body, secret),
            }
          : {}),
      },
      body,
    });

    // `fetch` resolves for 4xx and 5xx alike — only a network failure rejects —
    // so the status has to be checked explicitly or every delivery "succeeds".
    if (!response.ok) {
      const detail = await readCapped(response);
      throw new Error(
        `Endpoint returned ${response.status}${detail ? `: ${detail}` : ""}`,
      );
    }

    await recordSuccess(webhook._id, response.status);
    return { status: response.status };
  } catch (error) {
    const message =
      error.name === "AbortError"
        ? `No response within ${DELIVERY_TIMEOUT_MS / 1000}s`
        : error.message;
    // Only the final attempt counts against the circuit breaker; otherwise one
    // flaky delivery burns six of the twenty failures allowed.
    if (context.lastAttempt) await recordFailure(webhook._id, message);
    throw new Error(message);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Read a bounded slice of the response for the error message.
 *
 * Streamed with a byte budget rather than `response.text()`, which buffers the
 * whole body first: a receiver that answers 500 with a 40 MB HTML page would
 * otherwise put 40 MB into the worker's heap to produce a 200-character log
 * line. The stream is cancelled as soon as the budget is spent.
 */
async function readCapped(response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let read = 0;

  try {
    while (read < MAX_RESPONSE_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      read += value.byteLength;
      text += decoder.decode(value, { stream: true });
      if (text.length > 200) break;
    }
  } catch {
    return text.slice(0, 200).replace(/\s+/g, " ").trim();
  } finally {
    await reader.cancel().catch(() => {});
  }

  return text.slice(0, 200).replace(/\s+/g, " ").trim();
}

async function recordSuccess(id, statusCode) {
  await Webhook.updateOne(
    { _id: id },
    {
      $set: {
        lastDeliveryAt: new Date(),
        lastStatus: "success",
        lastStatusCode: statusCode,
        lastError: null,
        consecutiveFailures: 0,
      },
      $inc: { deliveredCount: 1 },
    },
  );
}

async function recordFailure(id, message) {
  const updated = await Webhook.findByIdAndUpdate(
    id,
    {
      $set: {
        lastDeliveryAt: new Date(),
        lastStatus: "failed",
        lastError: String(message).slice(0, 500),
      },
      $inc: { consecutiveFailures: 1, failedCount: 1 },
    },
    { returnDocument: "after", projection: { consecutiveFailures: 1 } },
  ).lean();

  if (updated && updated.consecutiveFailures >= FAILURE_LIMIT) {
    await Webhook.updateOne(
      { _id: id },
      {
        $set: {
          enabled: false,
          disabledReason: `Disabled automatically after ${FAILURE_LIMIT} consecutive failures`,
        },
      },
    );
    logger.warn({ webhookId: String(id) }, "Webhook disabled after failures");
  }
}

/**
 * Send a synthetic event so an operator can verify their receiver without
 * waiting for something to happen. Delivered inline rather than queued — the
 * point is the immediate answer.
 *
 * @param {string} webhookId
 */
export async function sendTestDelivery(webhookId) {
  const webhook = await Webhook.findById(webhookId, { events: 1 }).lean();
  if (!webhook) throw new Error("Webhook not found");

  return deliverWebhook(
    {
      webhookId: String(webhookId),
      event: webhook.events[0] || "session.connected",
      deliveryId: uuidv4(),
      occurredAt: new Date().toISOString(),
      payload: { test: true },
    },
    { lastAttempt: false },
  );
}
