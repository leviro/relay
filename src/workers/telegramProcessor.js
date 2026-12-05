/**
 * BullMQ processor for Telegram sends.
 *
 * Text stored on a job is canonical markdown; it is rendered to Telegram's
 * MarkdownV2 here, at send time, rather than at compose time — so the same
 * stored draft can be sent to either platform.
 */

import crypto from "node:crypto";
import { UnrecoverableError } from "bullmq";
import { CHANNELS } from "../events/channels.js";
import { createLogger } from "../lib/logger.js";
import { toTelegram } from "../lib/richText.js";
import {
  buildTelegramPoll,
  buildTelegramReplyMarkup,
} from "../lib/telegramInteractive.js";
import { readVideoMeta } from "../lib/videoMeta.js";
import { JobNames } from "../queues/telegramQueue.js";
import {
  claimTelegramJob,
  commitTelegramDelivery,
  DEFAULT_LEASE_MS,
  markTelegramMirrored,
  releaseTelegramClaim,
  renewTelegramClaim,
  startLeaseHeartbeat,
} from "../services/deliveryLease.js";
import { mirrorToWhatsApp } from "../services/messageMirror.js";
import {
  callApi,
  callApiWithFile,
  getActiveToken,
} from "../services/telegramApi.js";
import {
  classifyTelegramError,
  processTelegramCampaignBatch,
  retryDelayFor,
} from "./telegramHelpers.js";

export { classifyTelegramError, retryDelayFor };

const logger = createLogger("telegram-processor");

const MEDIA_METHODS = {
  image: { method: "sendPhoto", field: "photo" },
  video: { method: "sendVideo", field: "video" },
  audio: { method: "sendAudio", field: "audio" },
  document: { method: "sendDocument", field: "document" },
};

async function _sendAsBot({
  chatId,
  type,
  text,
  caption,
  mediaPath,
  interactive,
}) {
  const token = await getActiveToken();
  if (!token) {
    throw new Error("Telegram is not connected");
  }

  if (type === "poll") {
    return callApi(token, "sendPoll", buildTelegramPoll(interactive, chatId));
  }

  if (type === "buttons" || type === "list") {
    const { replyMarkup } = buildTelegramReplyMarkup(type, interactive);
    const body = [interactive?.body, interactive?.footer]
      .map((part) => String(part ?? "").trim())
      .filter(Boolean)
      .join("\n\n");

    return callApi(token, "sendMessage", {
      chat_id: chatId,
      text: toTelegram(body || text || ""),
      parse_mode: "MarkdownV2",
      disable_web_page_preview: true,
      reply_markup: replyMarkup,
    });
  }

  if (type === "text") {
    return callApi(token, "sendMessage", {
      chat_id: chatId,
      text: toTelegram(text || ""),
      parse_mode: "MarkdownV2",
      disable_web_page_preview: true,
    });
  }

  const media = MEDIA_METHODS[type] || MEDIA_METHODS.document;
  const videoFields = type === "video" ? await videoFieldsFor(mediaPath) : {};
  return callApiWithFile(token, media.method, media.field, mediaPath, {
    ...videoFields,
    chat_id: chatId,
    caption: caption ? toTelegram(caption) : undefined,
    parse_mode: caption ? "MarkdownV2" : undefined,
  });
}

async function videoFieldsFor(mediaPath) {
  const fields = { supports_streaming: true };
  const meta = mediaPath ? await readVideoMeta(mediaPath) : null;
  if (!meta) return fields;
  if (meta.durationSeconds) {
    fields.duration = Math.round(meta.durationSeconds);
  }
  if (meta.width && meta.height) {
    fields.width = meta.width;
    fields.height = meta.height;
  }
  return fields;
}

async function _sendAsUser({ chatId, type, text, caption, mediaPath }) {
  const { sendUserMessage } = await import("../services/telegramUserClient.js");
  const result = await sendUserMessage({
    chatId,
    text: type === "text" ? text || "" : caption || "",
    mediaPath: type === "text" ? null : mediaPath,
    mediaType: type,
  });
  return { message_id: result?.messageId };
}

async function _sendCampaignMessage({
  identity,
  chatId,
  messageType,
  text,
  caption,
  mediaPath,
  mediaPaths,
}) {
  const effectiveText = messageType === "text" ? text || "" : caption || "";
  const params = {
    chatId,
    type: messageType,
    text: effectiveText,
    caption: effectiveText,
    mediaPath: mediaPath || mediaPaths?.[0] || null,
  };

  const result =
    identity === "personal"
      ? await _sendAsUser(params)
      : await _sendAsBot(params);
  return { messageId: result?.message_id };
}

/**
 * Process one Telegram send job.
 *
 * @param {import('bullmq').Job} job
 * @param {import('ioredis').Redis} [publisher]
 * @param {{leaseMs?: number}} [options]
 * @returns {Promise<{messageId: number, chatId: string}>}
 */
export async function processTelegramJob(job, publisher, options = {}) {
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
  if (job.name === JobNames.CAMPAIGN_BATCH) {
    return processTelegramCampaignBatch(job, _sendCampaignMessage, publisher, {
      leaseMs,
    });
  }

  const {
    mongoJobId,
    chatId,
    identity,
    type,
    text,
    caption,
    mediaPath,
    interactive,
  } = job.data || {};

  const jobRecordId = mongoJobId || job.id;
  const attemptId = crypto.randomUUID();

  const claim = await claimTelegramJob(jobRecordId, attemptId, {
    attempts: (job.attemptsMade || 0) + 1,
    leaseMs,
  });
  if (claim.action === "skip") {
    if (claim.status === "cancelled") {
      logger.info(
        { jobId: jobRecordId, chatId },
        "Skipping cancelled Telegram job",
      );
      return { skipped: true, status: "cancelled", chatId };
    }
    logger.info(
      { jobId: jobRecordId, chatId, status: claim.status },
      "Replaying post-delivery finalization for already-delivered Telegram job",
    );
    if (!claim.record?.mirroredAt) {
      await mirrorToWhatsApp({
        chatId,
        type,
        text,
        caption,
        mediaPath,
        source: job.data?.source,
      });
      await markTelegramMirrored(jobRecordId).catch(() => {});
    }
    return {
      skipped: true,
      alreadyDelivered: true,
      status: claim.status,
      finalized: Boolean(claim.record?.finalizedAt),
      messageId: claim.record?.telegramMessageId,
      chatId,
    };
  }

  const heartbeat = claim.record
    ? startLeaseHeartbeat(
        () => renewTelegramClaim(jobRecordId, attemptId, { leaseMs }),
        { leaseMs },
      )
    : null;

  let result;
  try {
    if (identity === "personal" && ["poll", "buttons", "list"].includes(type)) {
      throw new UnrecoverableError(
        "Polls and interactive buttons can only be sent from the Telegram bot, not the personal account",
      );
    }

    result =
      identity === "personal"
        ? await _sendAsUser({ chatId, type, text, caption, mediaPath })
        : await _sendAsBot({
            chatId,
            type,
            text,
            caption,
            mediaPath,
            interactive,
          });
  } catch (error) {
    heartbeat?.stop();
    await releaseTelegramClaim(jobRecordId, attemptId).catch(() => {});
    const classified = classifyTelegramError(error);
    try {
      if (classified && typeof classified === "object") {
        classified.claimAttemptId = attemptId;
      }
    } catch {
      /* frozen error object */
    }
    throw classified;
  } finally {
    heartbeat?.stop();
  }

  await commitTelegramDelivery(jobRecordId, attemptId, result).catch(
    (error) => {
      logger.error(
        { err: error, jobId: jobRecordId },
        "Failed to persist delivered Telegram job state",
      );
    },
  );

  logger.info(
    { jobId: mongoJobId, chatId, messageId: result?.message_id },
    "Telegram message sent",
  );

  if (publisher) {
    await publisher
      .publish(
        CHANNELS.TELEGRAM_JOB_COMPLETED,
        JSON.stringify({
          jobId: mongoJobId,
          chatId,
          messageId: result?.message_id,
        }),
      )
      .catch(() => {
        /* a missed realtime nudge must not fail a delivered message */
      });
  }

  await mirrorToWhatsApp({
    chatId,
    type,
    text,
    caption,
    mediaPath,
    source: job.data?.source,
  });
  await markTelegramMirrored(jobRecordId).catch(() => {});

  return { messageId: result?.message_id, chatId };
}

export default { processTelegramJob, retryDelayFor, classifyTelegramError };
