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
  releaseTelegramClaim,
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

// Which Bot API method and multipart field each media type needs.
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
 * @returns {Promise<{messageId: number, chatId: string}>}
 */
export async function processTelegramJob(job, publisher) {
  if (job.name === JobNames.CAMPAIGN_BATCH) {
    return processTelegramCampaignBatch(job, _sendCampaignMessage, publisher);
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
  });
  if (claim.action === "skip") {
    logger.info(
      { jobId: jobRecordId, chatId, status: claim.status },
      "Skipping already-terminal Telegram job",
    );
    return {
      skipped: true,
      status: claim.status,
      messageId: claim.record?.telegramMessageId,
      chatId,
    };
  }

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
    await releaseTelegramClaim(jobRecordId, attemptId).catch(() => {});
    throw classifyTelegramError(error);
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

  return { messageId: result?.message_id, chatId };
}

export default { processTelegramJob, retryDelayFor, classifyTelegramError };
