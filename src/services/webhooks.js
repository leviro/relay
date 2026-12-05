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
import { UnrecoverableError } from "bullmq";
import { WEBHOOK_HEADERS } from "../events/webhookEvents.js";
import { pinnedLookup, requestThroughAgent } from "../lib/agentRequest.js";
import { createLogger } from "../lib/logger.js";
import { decryptSecret, encryptSecret } from "../lib/secretCrypto.js";
import {
  MAX_RESPONSE_BYTES,
  resolvePublicDestination,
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
          deliveryId: crypto.randomUUID(),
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
  // host that was public yesterday can point at 127.0.0.1 today. What comes
  // back is the set of addresses that passed, and the request below connects
  // to one of *those* — re-resolving would reopen the rebinding window the
  // check exists to close.
  const destination = await resolvePublicDestination(webhook.url);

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

  try {
    // `node:https`, not `fetch`: undici resolves the hostname itself with no
    // hook in between, so there is nowhere to hand it an approved address.
    // This request is a POST, and `requestThroughAgent` follows redirects for
    // GET/HEAD only — so a `302 http://169.254.169.254` is returned as a
    // non-2xx and reported, never followed.
    const response = await requestThroughAgent(webhook.url, {
      method: "POST",
      lookup: pinnedLookup(destination.addresses),
      timeoutMs: DELIVERY_TIMEOUT_MS,
      maxBytes: MAX_RESPONSE_BYTES,
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.byteLength(body)),
        "User-Agent": "leviro-relay-webhooks/1",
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

    // A 4xx or 5xx is an answer, not a transport failure, so the status has to
    // be checked explicitly or every delivery "succeeds". Permanent 4xx client
    // errors (everything except 408 timeout and 429 rate-limit) will not heal
    // on retry and abort immediately via UnrecoverableError.
    if (response.statusCode < 200 || response.statusCode >= 300) {
      const detail = describeBody(response.body);
      const message = `Endpoint returned ${response.statusCode}${detail ? `: ${detail}` : ""}`;
      const isPermanent =
        response.statusCode >= 400 &&
        response.statusCode < 500 &&
        response.statusCode !== 408 &&
        response.statusCode !== 429;
      throw isPermanent ? new UnrecoverableError(message) : new Error(message);
    }

    await recordSuccess(webhook._id, response.statusCode);
    return { status: response.statusCode };
  } catch (error) {
    const message = error.message;
    const isPermanent = error instanceof UnrecoverableError;
    // Only the final attempt (or an unrecoverable permanent 4xx) counts
    // against the circuit breaker; manual test deliveries never trip it.
    if (context.lastAttempt || (isPermanent && !context.isTest)) {
      await recordFailure(webhook._id, message);
    }
    throw isPermanent ? error : new Error(message);
  }
}

/**
 * A bounded slice of the response body, for the error message.
 *
 * The body is already capped at {@link MAX_RESPONSE_BYTES} while streaming, so
 * a receiver that answers 500 with a 40 MB HTML page never puts 40 MB in the
 * worker's heap. This only trims what is left to something a log line can
 * carry.
 *
 * @param {Buffer} body
 * @returns {string}
 */
function describeBody(body) {
  if (!body?.length) return "";
  return body
    .subarray(0, 400)
    .toString("utf8")
    .slice(0, 200)
    .replace(/\s+/g, " ")
    .trim();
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
      deliveryId: crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
      payload: { test: true },
    },
    { lastAttempt: false, isTest: true },
  );
}
