/**
 * API Controller — polls, interactive messages, status updates and campaigns.
 *
 * Separate from `apiController.js` only because that file already carries the
 * message and token surface; everything here follows the same conventions
 * (`res.apiSuccess` / `res.apiError`, `ApiErrorCodes`, `source: "api"`).
 *
 * One rule runs through all of it: an API caller gets the *same* code path as
 * the dashboard, never a parallel one. The same `normalizeInteractivePayload`
 * validates a poll, the same queue carries it, the same DTO describes it. A
 * second implementation is how the two surfaces drift until one of them is
 * subtly wrong.
 */

import { toCampaignDto } from "../dto/index.js";
import {
  INTERACTIVE_TYPES,
  interactivePreviewText,
  normalizeInteractivePayload,
} from "../lib/interactiveMessage.js";
import { normalizeJid } from "../lib/jid.js";
import { createLogger } from "../lib/logger.js";
import { ApiErrorCodes } from "../middleware/apiResponse.js";
import {
  createCampaign,
  getCampaignById,
  queueCampaign,
} from "../services/campaign.js";
import {
  editJobMessage,
  revokeJobMessage,
} from "../services/messageRevisions.js";
import { addJob } from "../services/queue.js";
import { getConnectionState } from "../services/sessionState.js";

const logger = createLogger("api-extras");

/** A campaign this endpoint will accept in one request. */
const MAX_API_RECIPIENTS = 5_000;

/**
 * Interactive formats and status updates cannot be queued against a dead
 * socket the way a plain scheduled text can — the caller wants to know now.
 *
 * @returns {boolean} true when the request should be refused with a 503
 */
function isDisconnected() {
  return getConnectionState().status !== "connected";
}

/**
 * POST /v1/messages/poll
 *
 * Body: `{ to, name, options: string[], selectableCount?, scheduleAt? }`
 */
export async function sendPoll(req, res) {
  try {
    const { to, scheduleAt, ...poll } = req.body || {};
    if (!to) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "Recipient 'to' is required",
        400,
      );
    }
    const jid = normalizeJid(to);
    if (!jid) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "Recipient 'to' is invalid",
        400,
      );
    }
    if (!scheduleAt && isDisconnected()) {
      return res.apiError(
        ApiErrorCodes.SERVICE_UNAVAILABLE,
        "WhatsApp is currently disconnected",
        503,
      );
    }

    // The same normalizer the dashboard uses, so an API-built poll cannot be
    // shaped in a way the compose form would have rejected.
    let payload;
    try {
      payload = normalizeInteractivePayload("poll", poll);
    } catch (error) {
      return res.apiError(ApiErrorCodes.VALIDATION_ERROR, error.message, 400);
    }

    const job = await addJob({
      jid,
      type: "poll",
      interactive: payload,
      text: interactivePreviewText("poll", payload),
      scheduleAt,
      source: "api",
    });

    return res.apiSuccess(
      {
        jobId: job.job_id,
        status: job.status,
        scheduledAt: job.schedule_at,
      },
      scheduleAt ? "Poll scheduled" : "Poll queued",
      201,
    );
  } catch (error) {
    logger.error({ err: error }, "API sendPoll error");
    return res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

/**
 * POST /v1/messages/interactive
 *
 * Body: `{ to, type: "buttons"|"list", scheduleAt?, ...payload }`
 */
export async function sendInteractive(req, res) {
  try {
    const { to, type, scheduleAt, ...rest } = req.body || {};
    if (!to) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "Recipient 'to' is required",
        400,
      );
    }
    if (!INTERACTIVE_TYPES.includes(type) || type === "poll") {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "'type' must be 'buttons' or 'list' — use /messages/poll for a poll",
        400,
      );
    }
    const jid = normalizeJid(to);
    if (!jid) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "Recipient 'to' is invalid",
        400,
      );
    }
    if (!scheduleAt && isDisconnected()) {
      return res.apiError(
        ApiErrorCodes.SERVICE_UNAVAILABLE,
        "WhatsApp is currently disconnected",
        503,
      );
    }

    let payload;
    try {
      payload = normalizeInteractivePayload(type, rest);
    } catch (error) {
      return res.apiError(ApiErrorCodes.VALIDATION_ERROR, error.message, 400);
    }

    const job = await addJob({
      jid,
      type,
      interactive: payload,
      // Stored so the queue row and any Telegram mirror have readable text —
      // a client that strips the buttons shows only this.
      text: interactivePreviewText(type, payload),
      scheduleAt,
      source: "api",
    });

    return res.apiSuccess(
      {
        jobId: job.job_id,
        status: job.status,
        scheduledAt: job.schedule_at,
      },
      scheduleAt
        ? "Interactive message scheduled"
        : "Interactive message queued",
      201,
    );
  } catch (error) {
    logger.error({ err: error }, "API sendInteractive error");
    return res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

/**
 * POST /v1/status — post a status update (a "story").
 *
 * `status@broadcast` is a real JID and the send path already special-cases it
 * (it needs the viewer list), so this is an ordinary job with a fixed
 * recipient rather than a separate mechanism.
 */
export async function sendStatus(req, res) {
  try {
    const { message, caption, scheduleAt } = req.body || {};
    const file = req.file;

    if (!file && (typeof message !== "string" || !message.trim())) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "A status needs 'message' text or a media file",
        400,
      );
    }
    if (!scheduleAt && isDisconnected()) {
      return res.apiError(
        ApiErrorCodes.SERVICE_UNAVAILABLE,
        "WhatsApp is currently disconnected",
        503,
      );
    }

    const type = file
      ? file.mimetype.startsWith("image/")
        ? "image"
        : file.mimetype.startsWith("video/")
          ? "video"
          : "document"
      : "text";

    const job = await addJob({
      jid: "status@broadcast",
      type,
      text: file ? null : message,
      caption: file ? caption || message || "" : null,
      mediaPath: file?.path || null,
      scheduleAt,
      source: "api",
    });

    return res.apiSuccess(
      { jobId: job.job_id, status: job.status, type },
      scheduleAt ? "Status scheduled" : "Status queued",
      201,
    );
  } catch (error) {
    logger.error({ err: error }, "API sendStatus error");
    return res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

/**
 * PATCH /v1/messages/:jobId — rewrite a queued or delivered message
 */
export async function editMessage(req, res) {
  try {
    const { text, caption, interactive } = req.body || {};
    if (text === undefined && caption === undefined && !interactive) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "'text', 'caption' or 'interactive' is required",
        400,
      );
    }
    const result = await editJobMessage(req.params.jobId, {
      text,
      caption,
      interactive,
    });
    return res.apiSuccess(
      { jobId: req.params.jobId, mode: result.mode },
      result.mode === "queued"
        ? "Message updated before sending"
        : "Message edited on WhatsApp",
    );
  } catch (error) {
    const notFound = error.message === "Job not found";
    return res.apiError(
      notFound ? ApiErrorCodes.NOT_FOUND : ApiErrorCodes.CONFLICT,
      error.message,
      notFound ? 404 : 409,
    );
  }
}

/**
 * DELETE /v1/messages/:jobId/message — recall a delivered message
 */
export async function revokeMessage(req, res) {
  try {
    await revokeJobMessage(req.params.jobId);
    return res.apiSuccess(
      { jobId: req.params.jobId },
      "Message deleted for everyone",
    );
  } catch (error) {
    const notFound = error.message === "Job not found";
    return res.apiError(
      notFound ? ApiErrorCodes.NOT_FOUND : ApiErrorCodes.CONFLICT,
      error.message,
      notFound ? 404 : 409,
    );
  }
}

/**
 * POST /v1/campaigns — create and optionally queue a campaign.
 *
 * Body: `{ name, recipients: (string | {jid, name})[], message, caption?,
 *   messageType?, delayMinSeconds?, delayMaxSeconds?, scheduledStartTime?,
 *   queue?: boolean, bypassWorkingHours?: boolean }`
 *
 * `queue` defaults to false. A campaign is a bulk send to a list a caller
 * built programmatically, and creating one by accident should leave a draft
 * to inspect rather than several thousand messages already in flight.
 */
export async function createApiCampaign(req, res) {
  try {
    const {
      name,
      recipients,
      message,
      caption,
      messageType = "text",
      delayMinSeconds,
      delayMaxSeconds,
      scheduledStartTime,
      queue = false,
      bypassWorkingHours = false,
    } = req.body || {};

    if (typeof name !== "string" || !name.trim()) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "'name' is required",
        400,
      );
    }
    if (!Array.isArray(recipients) || recipients.length === 0) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "'recipients' must be a non-empty array",
        400,
      );
    }
    if (recipients.length > MAX_API_RECIPIENTS) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        `At most ${MAX_API_RECIPIENTS} recipients per request`,
        400,
      );
    }
    if (messageType !== "text") {
      // Media campaigns need the files uploaded first; this endpoint takes
      // JSON only, so it is honest about the limit rather than half-working.
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "Only text campaigns can be created through the API",
        400,
      );
    }
    if (typeof message !== "string" || !message.trim()) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "'message' is required",
        400,
      );
    }

    const normalized = [];
    const invalid = [];
    for (const entry of recipients) {
      const raw = typeof entry === "string" ? entry : entry?.jid;
      const jid = normalizeJid(raw);
      if (!jid) invalid.push(String(raw));
      else normalized.push({ jid, name: entry?.name || null });
    }
    if (invalid.length > 0) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        `Invalid recipients: ${invalid.slice(0, 5).join(", ")}`,
        400,
        { invalidCount: invalid.length },
      );
    }

    const campaign = await createCampaign({
      name: name.trim(),
      messageType: "text",
      text: message,
      caption,
      delayMinSeconds,
      delayMaxSeconds,
      scheduledStartTime,
      source: "manual",
      recipientJids: normalized,
      createdBy: `api:${req.apiToken?.name || "unknown"}`,
    });

    if (!queue) {
      // Through the DTO, never the raw document — `createCampaign` returns a
      // Mongoose model, and spreading one into a response is how `__v` and the
      // whole recipients array end up on the wire.
      return res.apiSuccess(
        { campaign: toCampaignDto(campaign.toObject()) },
        "Campaign created as a draft — POST /campaigns/{id}/queue to start it",
        201,
      );
    }

    // An options object, not a positional flag: `queueCampaign` destructures
    // `{ bypassWorkingHours }`, and destructuring a boolean silently yields
    // `undefined` — so passing the bare value made the documented flag a
    // no-op that always read as false.
    const queued = await queueCampaign(String(campaign._id), {
      bypassWorkingHours: Boolean(bypassWorkingHours),
    });
    return res.apiSuccess(
      { campaign: toCampaignDto(queued.toObject?.() ?? queued) },
      "Campaign queued",
      201,
    );
  } catch (error) {
    logger.error({ err: error }, "API createCampaign error");
    // `queueCampaign` refuses a send outside working hours by throwing; that is
    // the caller's mistake, not ours.
    return res.apiError(ApiErrorCodes.VALIDATION_ERROR, error.message, 400);
  }
}

/**
 * POST /v1/campaigns/:id/queue — start a draft campaign
 */
export async function queueApiCampaign(req, res) {
  try {
    const campaign = await queueCampaign(req.params.id, {
      bypassWorkingHours: Boolean(req.body?.bypassWorkingHours),
    });
    return res.apiSuccess(
      { campaign: toCampaignDto(campaign.toObject?.() ?? campaign) },
      "Campaign queued",
    );
  } catch (error) {
    const notFound = error.message === "Campaign not found";
    return res.apiError(
      notFound ? ApiErrorCodes.NOT_FOUND : ApiErrorCodes.CONFLICT,
      error.message,
      notFound ? 404 : 409,
    );
  }
}

/**
 * GET /v1/campaigns/:id — progress and per-recipient state.
 *
 * The recipients array is capped rather than returned whole: a campaign can
 * hold tens of thousands of sub-documents, and an unbounded response is a
 * denial of service the caller pays for in memory and we pay for in bandwidth.
 */
export async function getApiCampaign(req, res) {
  try {
    const limit = Math.min(
      Math.max(Number(req.query.recipientLimit) || 200, 1),
      1_000,
    );
    const offset = Math.max(Number(req.query.recipientOffset) || 0, 0);
    // The cap is now enforced by the query rather than by slicing what the
    // database already sent: recipients are their own collection, so only the
    // requested page is read at all.
    const campaign = await getCampaignById(req.params.id, {
      recipientOffset: offset,
      recipientLimit: limit,
    });
    if (!campaign) {
      return res.apiError(ApiErrorCodes.NOT_FOUND, "Campaign not found", 404);
    }
    return res.apiSuccess(campaign);
  } catch (error) {
    return res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

/**
 * GET /v1/session — connection state, so a caller can decide whether to send
 * now or schedule.
 */
export async function getSession(_req, res) {
  const state = getConnectionState();
  return res.apiSuccess({
    status: state.status,
    connected: state.status === "connected",
    phoneNumber: state.phoneNumber || null,
    name: state.name || null,
    lastConnected: state.lastConnected || null,
    // A directory sync in progress means sends are held back, which is
    // otherwise indistinguishable from a stuck queue.
    directorySyncing: Boolean(state.directorySyncing),
  });
}

export default {
  sendPoll,
  sendInteractive,
  sendStatus,
  editMessage,
  revokeMessage,
  createApiCampaign,
  queueApiCampaign,
  getApiCampaign,
  getSession,
};
