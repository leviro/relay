/**
 * Webhooks Controller
 *
 * CRUD over webhook subscriptions plus a "send one now" test.
 *
 * Two rules shape every handler here. The signing secret is returned exactly
 * once — in the response that created or rotated it — because after that there
 * is no plaintext copy anywhere; it exists only as ciphertext the sender
 * decrypts. And the URL is validated at write time rather than only at send
 * time, so a typo is a form error instead of a silently dead integration.
 */

import {
  toWebhookDto,
  toWebhookDtoList,
  WEBHOOK_PROJECTION,
} from "../dto/index.js";
import {
  WEBHOOK_EVENT_GROUPS,
  WEBHOOK_EVENT_NAMES,
} from "../events/webhookEvents.js";
import { createLogger } from "../lib/logger.js";
import {
  sendError,
  sendSuccess,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { normalizeWebhookUrl } from "../lib/ssrfGuard.js";
import { Webhook } from "../models/Webhook.js";
import {
  encodeSecret,
  generateWebhookSecret,
  sendTestDelivery,
} from "../services/webhooks.js";

const logger = createLogger("webhooks-controller");

const MAX_WEBHOOKS = 25;

/**
 * @param {unknown} value
 * @returns {string[]} the validated subscription list
 * @throws when the list is empty or names an event that does not exist
 */
function normalizeEvents(value) {
  const list = Array.isArray(value) ? value : [];
  const unknown = list.filter((name) => !WEBHOOK_EVENT_NAMES.includes(name));
  if (unknown.length > 0) {
    throw new Error(`Unknown event: ${unknown.join(", ")}`);
  }
  const unique = [...new Set(list)];
  if (unique.length === 0) {
    throw new Error("Choose at least one event");
  }
  return unique;
}

/**
 * GET /webhooks — list endpoints and the event catalogue the picker renders
 */
export async function listWebhooks(_req, res) {
  try {
    const docs = await Webhook.find({}, WEBHOOK_PROJECTION)
      .sort({ createdAt: -1 })
      .limit(MAX_WEBHOOKS)
      .lean();
    return sendSuccess(res, {
      webhooks: toWebhookDtoList(docs),
      eventGroups: WEBHOOK_EVENT_GROUPS,
    });
  } catch (error) {
    logger.error({ err: error }, "List webhooks error");
    return sendError(res, error.message, 500);
  }
}

/**
 * POST /webhooks — create an endpoint. The generated secret is in the response
 * and will never be shown again.
 */
export async function createWebhook(req, res) {
  try {
    const { name, url, events, description = "" } = req.body || {};
    if (typeof name !== "string" || !name.trim()) {
      return sendValidationError(res, ["A name is required"]);
    }

    const count = await Webhook.estimatedDocumentCount();
    if (count >= MAX_WEBHOOKS) {
      return sendError(res, `At most ${MAX_WEBHOOKS} webhooks`, 400);
    }

    const normalizedUrl = normalizeWebhookUrl(url);
    const subscribedEvents = normalizeEvents(events);
    const secret = generateWebhookSecret();

    const created = await Webhook.create({
      name: name.trim(),
      url: normalizedUrl,
      events: subscribedEvents,
      description: String(description).slice(0, 500),
      createdBy: req.user?.username || "admin",
      ...encodeSecret(secret),
    });

    logger.info({ webhookId: String(created._id) }, "Webhook created");
    return sendSuccess(
      res,
      { webhook: toWebhookDto(created.toObject()), secret },
      "Webhook created",
    );
  } catch (error) {
    logger.error({ err: error }, "Create webhook error");
    return sendError(res, error.message, 400);
  }
}

/**
 * PATCH /webhooks/:id — update. Fields are picked one by one rather than
 * spread from the body: a spread would let a request set `secret`,
 * `deliveredCount` or `consecutiveFailures` directly.
 */
export async function updateWebhook(req, res) {
  try {
    const { name, url, events, description, enabled } = req.body || {};
    const update = {};

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return sendValidationError(res, ["A name is required"]);
      }
      update.name = name.trim();
    }
    if (url !== undefined) update.url = normalizeWebhookUrl(url);
    if (events !== undefined) update.events = normalizeEvents(events);
    if (description !== undefined) {
      update.description = String(description).slice(0, 500);
    }
    if (enabled !== undefined) {
      update.enabled = Boolean(enabled);
      // Re-enabling by hand clears the circuit breaker; otherwise the endpoint
      // would be switched off again on its very next failure.
      if (update.enabled) {
        update.consecutiveFailures = 0;
        update.disabledReason = null;
      }
    }

    if (Object.keys(update).length === 0) {
      return sendValidationError(res, ["Nothing to change"]);
    }

    const updated = await Webhook.findByIdAndUpdate(
      req.params.id,
      { $set: update },
      { returnDocument: "after", projection: WEBHOOK_PROJECTION },
    ).lean();
    if (!updated) return sendError(res, "Webhook not found", 404);

    return sendSuccess(
      res,
      { webhook: toWebhookDto(updated) },
      "Webhook saved",
    );
  } catch (error) {
    logger.error({ err: error }, "Update webhook error");
    return sendError(res, error.message, 400);
  }
}

/**
 * POST /webhooks/:id/secret — rotate the signing secret
 */
export async function rotateWebhookSecret(req, res) {
  try {
    const secret = generateWebhookSecret();
    const updated = await Webhook.findByIdAndUpdate(
      req.params.id,
      { $set: encodeSecret(secret) },
      { returnDocument: "after", projection: WEBHOOK_PROJECTION },
    ).lean();
    if (!updated) return sendError(res, "Webhook not found", 404);

    logger.info({ webhookId: req.params.id }, "Webhook secret rotated");
    return sendSuccess(
      res,
      { webhook: toWebhookDto(updated), secret },
      "Secret rotated — the old one stops working immediately",
    );
  } catch (error) {
    logger.error({ err: error }, "Rotate webhook secret error");
    return sendError(res, error.message, 400);
  }
}

/**
 * POST /webhooks/:id/test — deliver a synthetic event now
 */
export async function testWebhook(req, res) {
  try {
    const result = await sendTestDelivery(req.params.id);
    return sendSuccess(res, result, "Test delivery accepted");
  } catch (error) {
    // A failed test is the expected outcome half the time — it is how the
    // operator finds out their URL is wrong — so it is reported as a plain 400
    // with the reason rather than logged as an application error.
    logger.info(
      { err: error, webhookId: req.params.id },
      "Webhook test failed",
    );
    return sendError(res, error.message, 400);
  }
}

/**
 * DELETE /webhooks/:id
 */
export async function deleteWebhook(req, res) {
  try {
    const result = await Webhook.deleteOne({ _id: req.params.id });
    if (result.deletedCount === 0) {
      return sendError(res, "Webhook not found", 404);
    }
    return sendSuccess(res, null, "Webhook deleted");
  } catch (error) {
    logger.error({ err: error }, "Delete webhook error");
    return sendError(res, error.message, 400);
  }
}
