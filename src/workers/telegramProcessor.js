/**
 * BullMQ processor for Telegram sends.
 *
 * Text stored on a job is canonical markdown; it is rendered to Telegram's
 * MarkdownV2 here, at send time, rather than at compose time — so the same
 * stored draft can be sent to either platform.
 */

import { CHANNELS } from "../events/channels.js";
import { createLogger } from "../lib/logger.js";
import { toTelegram } from "../lib/richText.js";
import { JobNames } from "../queues/telegramQueue.js";
import { updateRecipientStatus } from "../services/campaign.js";
import {
  callApi,
  callApiWithFile,
  getActiveToken,
  TelegramApiError,
} from "../services/telegramApi.js";
import { markTelegramJobActive } from "../services/telegramMessages.js";

const logger = createLogger("telegram-processor");

// Which Bot API method and multipart field each media type needs.
const MEDIA_METHODS = {
  image: { method: "sendPhoto", field: "photo" },
  video: { method: "sendVideo", field: "video" },
  audio: { method: "sendAudio", field: "audio" },
  document: { method: "sendDocument", field: "document" },
};

/**
 * Process one Telegram send job.
 *
 * @param {import('bullmq').Job} job
 * @param {import('ioredis').Redis} [publisher]
 * @returns {Promise<{messageId: number, chatId: string}>}
 */
export async function processTelegramJob(job, publisher) {
  if (job.name === JobNames.CAMPAIGN_BATCH) {
    // Campaign jobs aren't backed by a TelegramMessage document — they write
    // their own progress straight to the Campaign doc and publish their own
    // channel, the same split messageProcessor.js's campaign-batch case uses.
    return _processTelegramCampaignBatch(job, publisher);
  }

  const { mongoJobId, chatId, type, text, caption, mediaPath } = job.data || {};

  await markTelegramJobActive(mongoJobId || job.id, job.attemptsMade + 1);

  const token = await getActiveToken();
  if (!token) {
    // Thrown, not swallowed: BullMQ retries once Telegram is configured, the
    // same way the WhatsApp side waits for a reconnect.
    throw new Error("Telegram is not connected");
  }

  let result;
  if (type === "text") {
    result = await callApi(token, "sendMessage", {
      chat_id: chatId,
      text: toTelegram(text || ""),
      parse_mode: "MarkdownV2",
      disable_web_page_preview: true,
    });
  } else {
    const media = MEDIA_METHODS[type] || MEDIA_METHODS.document;
    result = await callApiWithFile(
      token,
      media.method,
      media.field,
      mediaPath,
      {
        chat_id: chatId,
        caption: caption ? toTelegram(caption) : undefined,
        parse_mode: caption ? "MarkdownV2" : undefined,
      },
    );
  }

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

  return { messageId: result?.message_id, chatId };
}

/**
 * Send one campaign recipient's message via whichever Telegram identity the
 * campaign picked. `text` is the caption for media types — mirrors how the
 * WhatsApp campaign path treats `caption` as authoritative once the type
 * isn't plain text.
 *
 * @param {object} params
 * @param {"bot"|"personal"} params.identity
 * @param {string} params.chatId
 * @param {string} params.messageType
 * @param {string} [params.text]
 * @param {string} [params.caption]
 * @param {string} [params.mediaPath]
 * @param {string[]} [params.mediaPaths]
 * @returns {Promise<{messageId: number|undefined}>}
 */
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
  const path = mediaPath || mediaPaths?.[0] || null;

  if (identity === "personal") {
    // Lazy import: this pulls in the MTProto client, which installations that
    // never connect a personal Telegram account shouldn't have to load.
    const { sendUserMessage } = await import(
      "../services/telegramUserClient.js"
    );
    return sendUserMessage({ chatId, text: effectiveText, mediaPath: path });
  }

  const token = await getActiveToken();
  if (!token) throw new Error("Telegram is not connected");

  if (messageType === "text") {
    const result = await callApi(token, "sendMessage", {
      chat_id: chatId,
      text: toTelegram(effectiveText),
      parse_mode: "MarkdownV2",
      disable_web_page_preview: true,
    });
    return { messageId: result?.message_id };
  }

  const media = MEDIA_METHODS[messageType] || MEDIA_METHODS.document;
  const result = await callApiWithFile(token, media.method, media.field, path, {
    chat_id: chatId,
    caption: effectiveText ? toTelegram(effectiveText) : undefined,
    parse_mode: effectiveText ? "MarkdownV2" : undefined,
  });
  return { messageId: result?.message_id };
}

/**
 * Process a Telegram campaign-batch job entry — same shape as
 * messageProcessor.js's `_processCampaignBatch`: write the recipient's
 * terminal status to the Campaign doc only once retries are exhausted, and
 * publish progress after every attempt.
 *
 * @param {import('bullmq').Job} job
 * @param {import('ioredis').Redis} [publisher]
 */
async function _processTelegramCampaignBatch(job, publisher) {
  const {
    campaignId,
    recipientIndex,
    chatId,
    name: recipientName,
    identity,
  } = job.data;
  const bullmqJobId = job.id;

  try {
    const result = await _sendCampaignMessage({
      ...job.data,
      identity,
      chatId,
    });

    const campaign = await updateRecipientStatus(
      campaignId,
      recipientIndex,
      "sent",
      { sentAt: new Date(), bullmqJobId },
    );

    if (publisher && campaign) {
      const progress = Math.round(
        ((campaign.sentCount + campaign.failedCount) /
          campaign.totalRecipients) *
          100,
      );
      await publisher.publish(
        CHANNELS.TELEGRAM_CAMPAIGN_PROGRESS,
        JSON.stringify({
          campaignId,
          progress,
          sentCount: campaign.sentCount,
          failedCount: campaign.failedCount,
          total: campaign.totalRecipients,
          lastStatus: "sent",
          lastJid: chatId,
          lastName: recipientName,
          isDone: campaign.status === "done" || progress >= 100,
        }),
      );
    }

    return result;
  } catch (err) {
    const maxAttempts = job.opts.attempts || 1;
    const willRetry = job.attemptsMade + 1 < maxAttempts;
    const campaign = willRetry
      ? null
      : await updateRecipientStatus(campaignId, recipientIndex, "failed", {
          error: err.message,
          bullmqJobId,
        });

    if (publisher && campaign) {
      const progress = Math.round(
        ((campaign.sentCount + campaign.failedCount) /
          campaign.totalRecipients) *
          100,
      );
      await publisher.publish(
        CHANNELS.TELEGRAM_CAMPAIGN_PROGRESS,
        JSON.stringify({
          campaignId,
          progress,
          sentCount: campaign.sentCount,
          failedCount: campaign.failedCount,
          total: campaign.totalRecipients,
          lastStatus: "failed",
          lastJid: chatId,
          lastError: err.message,
        }),
      );
    }

    throw err;
  }
}

/**
 * How long BullMQ should wait before retrying, honouring Telegram's own
 * `retry_after` when it rate-limits us.
 *
 * @param {unknown} error
 * @returns {number|null} milliseconds, or null to use the default backoff
 */
export function retryDelayFor(error) {
  if (error instanceof TelegramApiError && error.retryAfter) {
    return error.retryAfter * 1000;
  }
  return null;
}

export default { processTelegramJob, retryDelayFor };
