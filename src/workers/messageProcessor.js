/**
 * Message Processor (BullMQ Worker Handler)
 * Processes each job type: send-text, send-media, send-album, campaign-batch
 */

import { CHANNELS } from "../events/channels.js";
import { createLogger } from "../lib/logger.js";
import { updateRecipientStatus } from "../services/campaign.js";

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
    isConnected,
  } = await import("../services/whatsapp.js");

  if (!isConnected()) {
    throw new Error("WhatsApp is not connected — job will retry");
  }

  logger.info({ jobName: name, jid: data.jid, bullmqJobId }, "Processing job");

  let result = null;

  switch (name) {
    case "send-text":
      if (!data.text) throw new Error("Missing text content");
      result = await sendTextMessage(data.jid, data.text);
      break;

    case "send-media":
      result = await _sendMedia(data, {
        sendImageMessage,
        sendVideoMessage,
        sendAudioMessage,
        sendDocumentMessage,
      });
      break;

    case "send-album":
      if (!data.mediaPaths?.length)
        throw new Error("Missing mediaPaths for album");
      result = await sendMediaAlbum(
        data.jid,
        data.mediaPaths,
        data.caption || "",
      );
      break;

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
        },
        publisher,
      );
      return result; // campaign-batch handles its own pub/sub publishing

    default:
      throw new Error(`Unknown job name: ${name}`);
  }

  // Publish JOB_COMPLETED for single-target jobs
  if (publisher) {
    await publisher.publish(
      CHANNELS.JOB_COMPLETED,
      JSON.stringify({
        bullmqJobId,
        jobName: name,
        jid: data.jid,
        source: data.source || "dashboard",
      }),
    );
  }

  return result;
}

/**
 * Handle media dispatch by message type
 */
async function _sendMedia(
  data,
  { sendImageMessage, sendVideoMessage, sendAudioMessage, sendDocumentMessage },
) {
  switch (data.type || data.messageType) {
    case "image":
      return sendImageMessage(
        data.jid,
        data.mediaPath || data.mediaPaths?.[0],
        data.caption || "",
      );
    case "video":
      return sendVideoMessage(
        data.jid,
        data.mediaPath || data.mediaPaths?.[0],
        data.caption || "",
      );
    case "audio":
      return sendAudioMessage(
        data.jid,
        data.mediaPath || data.mediaPaths?.[0],
        data.ptt || false,
      );
    case "document":
      return sendDocumentMessage(
        data.jid,
        data.mediaPath || data.mediaPaths?.[0],
        data.caption || "",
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
        result = await senders.sendTextMessage(jid, data.text);
        break;
      case "album":
        result = await senders.sendMediaAlbum(
          jid,
          data.mediaPaths,
          data.caption,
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
    // Update MongoDB recipient status
    const campaign = await updateRecipientStatus(
      campaignId,
      recipientIndex,
      "failed",
      {
        error: err.message,
        bullmqJobId,
      },
    );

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
