/**
 * Message Processor (BullMQ Worker Handler)
 * Processes each job type: send-text, send-media, send-album, campaign-batch
 */

import { CHANNELS } from "../events/channels.js";
import { createLogger } from "../lib/logger.js";
import { toWhatsApp } from "../lib/richText.js";
import { updateRecipientStatus } from "../services/campaign.js";
import { markBullJobActive } from "../services/queue.js";

const logger = createLogger("message-processor");

/**
 * Main job processor — called by BullMQ worker for each job
 * @param {import('bullmq').Job} job
 * @param {Object} sock - Baileys socket instance
 * @param {import('ioredis').Redis} publisher - Redis for pub/sub
 */
export async function processMessageJob(job, _sock, publisher) {
  const { name, data, id: bullmqJobId } = job;

  // Lazy import to avoid circular deps
  const {
    sendTextMessage,
    sendImageMessage,
    sendVideoMessage,
    sendAudioMessage,
    sendDocumentMessage,
    sendMediaAlbum,
    sendMediaFromUrl,
    sendPollMessage,
    sendInteractiveMessage,
    isConnected,
  } = await import("../services/whatsapp.js");

  if (!isConnected()) {
    throw new Error("WhatsApp is not connected — job will retry");
  }

  logger.info({ jobName: name, jid: data.jid, bullmqJobId }, "Processing job");
  await markBullJobActive(bullmqJobId, job.attemptsMade + 1).catch((error) => {
    logger.error(
      { err: error, bullmqJobId },
      "Failed to mirror active job state to MongoDB",
    );
  });

  let result = null;

  switch (name) {
    case "send-text":
      if (!data.text) throw new Error("Missing text content");
      result = await sendTextMessage(data.jid, toWhatsApp(data.text));
      break;

    case "send-media":
      result = await _sendMedia(data, {
        sendImageMessage,
        sendVideoMessage,
        sendAudioMessage,
        sendDocumentMessage,
        sendMediaFromUrl,
      });
      break;

    case "send-album":
      if (!data.mediaPaths?.length)
        throw new Error("Missing mediaPaths for album");
      result = await sendMediaAlbum(
        data.jid,
        data.mediaPaths,
        toWhatsApp(data.caption || ""),
      );
      break;

    case "send-poll":
      if (!data.interactive) throw new Error("Missing poll payload");
      result = await sendPollMessage(data.jid, data.interactive);
      break;

    case "send-interactive":
      if (!data.interactive) throw new Error("Missing interactive payload");
      result = await sendInteractiveMessage(
        data.jid,
        data.type,
        data.interactive,
      );
      break;

    // Campaign-wide edits and recalls ride the send queue so they inherit its
    // throttle — rewriting N delivered messages is N sends to WhatsApp.
    case "edit-message":
    case "revoke-message":
      return _processRevision(name, data);

    case "campaign-batch":
      result = await _processCampaignBatch(
        job,
        data,
        {
          sendTextMessage,
          sendImageMessage,
          sendVideoMessage,
          sendAudioMessage,
          sendDocumentMessage,
          sendMediaAlbum,
          sendMediaFromUrl,
        },
        publisher,
      );
      return result; // campaign-batch handles its own pub/sub publishing

    default:
      throw new Error(`Unknown job name: ${name}`);
  }

  // Mirror to any linked Telegram chats. Deliberately after the WhatsApp send
  // succeeded and deliberately non-fatal: a Telegram outage must not mark a
  // delivered WhatsApp message as failed.
  const { mirrorToTelegram } = await import("../services/messageMirror.js");
  // An interactive message mirrors as its plain-text rendering, so the options
  // still reach the linked chat, just without the controls.
  //
  // To be accurate about why: the Bot API *does* have `sendPoll` and inline
  // keyboards. What it has no equivalent of is WhatsApp's list-menu sheet, and
  // wiring up reply buttons would need an inbound `callback_query` receiver
  // this app deliberately does not have. So this is a limit of what is
  // implemented here, not of Telegram — worth knowing before someone "fixes"
  // it by assuming the platform cannot do it.
  const { interactivePreviewText } = await import(
    "../lib/interactiveMessage.js"
  );
  const mirroredText = data.interactive
    ? interactivePreviewText(data.type, data.interactive)
    : data.text;
  await mirrorToTelegram({
    jid: data.jid,
    type: name === "send-text" ? "text" : data.type || "document",
    text: mirroredText,
    caption: data.caption,
    mediaPath: data.mediaPath || data.mediaPaths?.[0] || null,
    source: data.source,
    jobId: data.mongoJobId || bullmqJobId,
  });

  return result;
}

/**
 * Rewrite or recall one already-delivered campaign message.
 *
 * A failure here is per-recipient and retried by BullMQ; it never touches the
 * campaign's sent/failed counters, which describe the original delivery and
 * stay true whether or not the follow-up edit lands.
 *
 * @param {"edit-message"|"revoke-message"} name
 * @param {{campaignId: string, recipientIndex: number, jid: string,
 *   messageKey: object, text?: string}} data
 */
async function _processRevision(name, data) {
  const { deleteMessage, editMessage } = await import(
    "../services/whatsapp.js"
  );
  const { markRecipientRevision } = await import(
    "../services/messageRevisions.js"
  );

  if (!data.messageKey?.id) throw new Error("Missing message key");

  if (name === "revoke-message") {
    await deleteMessage(data.jid, data.messageKey);
    await markRecipientRevision(
      data.campaignId,
      data.recipientIndex,
      "revoked",
    );
    return { revoked: true };
  }

  if (!data.text) throw new Error("Missing replacement text");
  await editMessage(data.jid, data.messageKey, data.text);
  await markRecipientRevision(data.campaignId, data.recipientIndex, "edited");
  return { edited: true };
}

/**
 * Handle media dispatch by message type
 */
async function _sendMedia(
  data,
  {
    sendImageMessage,
    sendVideoMessage,
    sendAudioMessage,
    sendDocumentMessage,
    sendMediaFromUrl,
  },
) {
  const caption = toWhatsApp(data.caption || "");
  switch (data.type || data.messageType) {
    case "image":
      return data.mediaUrl
        ? sendMediaFromUrl(data.jid, "image", data.mediaUrl, caption)
        : sendImageMessage(
            data.jid,
            data.mediaPath || data.mediaPaths?.[0],
            caption,
          );
    case "video":
      return data.mediaUrl
        ? sendMediaFromUrl(data.jid, "video", data.mediaUrl, caption)
        : sendVideoMessage(
            data.jid,
            data.mediaPath || data.mediaPaths?.[0],
            caption,
          );
    case "audio":
      return data.mediaUrl
        ? sendMediaFromUrl(data.jid, "audio", data.mediaUrl)
        : sendAudioMessage(
            data.jid,
            data.mediaPath || data.mediaPaths?.[0],
            data.ptt || false,
          );
    case "document":
      return sendDocumentMessage(
        data.jid,
        data.mediaPath || data.mediaPaths?.[0],
        caption,
      );
    default:
      throw new Error(`Unknown media type: ${data.type}`);
  }
}

/**
 * Process a campaign-batch job entry
 */
async function _processCampaignBatch(job, data, senders, publisher) {
  const { campaignId, recipientIndex, jid, name: recipientName } = data;
  const bullmqJobId = job.id;

  try {
    let result;
    switch (data.messageType) {
      case "text":
        result = await senders.sendTextMessage(jid, toWhatsApp(data.text));
        break;
      case "album":
        result = await senders.sendMediaAlbum(
          jid,
          data.mediaPaths,
          toWhatsApp(data.caption || ""),
        );
        break;
      default:
        result = await _sendMedia(data, senders);
    }

    // Update MongoDB recipient status
    const campaign = await updateRecipientStatus(
      campaignId,
      recipientIndex,
      "sent",
      {
        sentAt: new Date(),
        bullmqJobId,
        // Without the key this recipient's message can never be edited or
        // recalled — WhatsApp addresses both by key, not by chat.
        messageKey: result?.key ? JSON.stringify(result.key) : null,
      },
    );

    // Publish progress
    if (publisher && campaign) {
      const progress = Math.round(
        ((campaign.sentCount + campaign.failedCount) /
          campaign.totalRecipients) *
          100,
      );
      await publisher.publish(
        CHANNELS.CAMPAIGN_PROGRESS,
        JSON.stringify({
          campaignId,
          progress,
          sentCount: campaign.sentCount,
          failedCount: campaign.failedCount,
          total: campaign.totalRecipients,
          lastStatus: "sent",
          lastJid: jid,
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

    // Publish progress even on failure
    if (publisher && campaign) {
      const progress = Math.round(
        ((campaign.sentCount + campaign.failedCount) /
          campaign.totalRecipients) *
          100,
      );
      await publisher.publish(
        CHANNELS.CAMPAIGN_PROGRESS,
        JSON.stringify({
          campaignId,
          progress,
          sentCount: campaign.sentCount,
          failedCount: campaign.failedCount,
          total: campaign.totalRecipients,
          lastStatus: "failed",
          lastJid: jid,
          lastError: err.message,
        }),
      );
    }

    throw err; // Re-throw so BullMQ can retry
  }
}
