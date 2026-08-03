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
