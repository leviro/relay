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
  buildTelegramPoll,
  buildTelegramReplyMarkup,
} from "../lib/telegramInteractive.js";
import { readVideoMeta } from "../lib/videoMeta.js";
import { JobNames } from "../queues/telegramQueue.js";
import { updateRecipientStatus } from "../services/campaign.js";
import { mirrorToWhatsApp } from "../services/messageMirror.js";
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
 * Send one message through the Bot API.
 *
 * @param {{chatId: string, type: string, text?: string, caption?: string, mediaPath?: string}} params
 * @returns {Promise<{message_id?: number}>}
 */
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
    // Thrown, not swallowed: BullMQ retries once Telegram is configured, the
    // same way the WhatsApp side waits for a reconnect.
    throw new Error("Telegram is not connected");
  }

  // A poll is its own Bot API method, not a message with a keyboard.
  if (type === "poll") {
    return callApi(token, "sendPoll", buildTelegramPoll(interactive, chatId));
  }

  // Buttons and list menus are an ordinary message carrying a `reply_markup`.
  if (type === "buttons" || type === "list") {
    const { replyMarkup } = buildTelegramReplyMarkup(type, interactive);
    // The body is built from the payload, *not* from the stored `text`. That
    // field holds the flattened rendering ("Confirm?\n[Yes] [No]") which the
    // queue row and the WhatsApp fallback need — sending it here would print
    // the button labels above the real buttons.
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
  // Telegram generates the preview itself for a video it can seek, which it
  // will only do when told the clip supports streaming.
  const videoFields = type === "video" ? await videoFieldsFor(mediaPath) : {};
  return callApiWithFile(token, media.method, media.field, mediaPath, {
    ...videoFields,
    chat_id: chatId,
    caption: caption ? toTelegram(caption) : undefined,
    parse_mode: caption ? "MarkdownV2" : undefined,
  });
}

/**
 * Duration and dimensions for `sendVideo`, when the container yields them.
 *
 * Optional on the Bot API — but supplying them is what turns "a file Telegram
 * has to probe" into "a video it can render a poster frame for", and a wrong
 * or missing size is the difference between a thumbnail and a grey box.
 *
 * @param {string} mediaPath
 * @returns {Promise<object>}
 */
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

/**
 * Send one message as the connected personal account.
 *
 * MTProto takes structural entities instead of escaped MarkdownV2, so the
 * canonical text goes through `toEntitySpans` inside `sendUserMessage` rather
 * than being rendered here. The returned shape is normalised to the Bot API's
 * so the caller doesn't have to care which identity ran.
 *
 * @param {{chatId: string, type: string, text?: string, caption?: string, mediaPath?: string}} params
 * @returns {Promise<{message_id?: number}>}
 */
async function _sendAsUser({ chatId, type, text, caption, mediaPath }) {
  // Lazy import: this pulls in the MTProto client, which installations that
  // never connect a personal Telegram account shouldn't have to load.
  const { sendUserMessage } = await import("../services/telegramUserClient.js");
  const result = await sendUserMessage({
    chatId,
    text: type === "text" ? text || "" : caption || "",
    mediaPath: type === "text" ? null : mediaPath,
    // MTProto infers nothing from the bytes: without the type a video is
    // uploaded as a plain file and arrives with no thumbnail.
    mediaType: type,
  });
  return { message_id: result?.messageId };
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
    // Campaign jobs aren't backed by a TelegramMessage document — they write
    // their own progress straight to the Campaign doc and publish their own
    // channel, the same split messageProcessor.js's campaign-batch case uses.
    return _processTelegramCampaignBatch(job, publisher);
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

  await markTelegramJobActive(mongoJobId || job.id, job.attemptsMade + 1);

  // Polls and keyboards are Bot API features. The personal account speaks
  // MTProto, where they are a different construct entirely — refused here
  // rather than silently sent as bare text the recipient cannot act on.
  if (identity === "personal" && ["poll", "buttons", "list"].includes(type)) {
    throw new Error(
      "Polls and interactive buttons can only be sent from the Telegram bot, not the personal account",
    );
  }

  const result =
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

  // Mirror to any linked WhatsApp target.
  //
  // Here, in the worker, rather than in the controller that queued the job —
  // which is where it used to be, and why mirroring appeared not to work at
  // all. Only `telegramController.sendMessage` called it, so a Telegram
  // message sent from the Telegram page mirrored and the identical message
  // sent from Compose did not. The WhatsApp direction has always mirrored from
  // its own processor, so putting this beside it makes the two symmetric: both
  // fire once, on delivery, wherever the send was composed.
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
