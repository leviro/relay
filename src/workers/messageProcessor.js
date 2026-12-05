/**
 * Message Processor (BullMQ Worker Handler)
 * Processes each job type: send-text, send-media, send-album, campaign-batch
 */

import crypto from "node:crypto";
import { UnrecoverableError } from "bullmq";
import { createLogger } from "../lib/logger.js";
import { toWhatsApp } from "../lib/richText.js";
import {
  claimMessageJob,
  commitMessageDelivery,
  releaseMessageClaim,
} from "../services/deliveryLease.js";
import {
  parseStoredKey,
  processCampaignBatch,
  processRevision,
  sendMedia,
} from "./messageHelpers.js";

const logger = createLogger("message-processor");

/**
 * Main job processor — called by BullMQ worker for each job
 * @param {import('bullmq').Job} job
 * @param {Object} _sock - Baileys socket instance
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

  // Campaign-wide edits and recalls ride the send queue so they inherit its
  // throttle — rewriting N delivered messages is N sends to WhatsApp.
  if (name === "edit-message" || name === "revoke-message") {
    return processRevision(name, data);
  }

  if (name === "campaign-batch") {
    return processCampaignBatch(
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
  }

  const attemptId = crypto.randomUUID();
  const claim = await claimMessageJob(bullmqJobId, attemptId, {
    attempts: (job.attemptsMade || 0) + 1,
  });
  if (claim.action === "skip") {
    logger.info(
      { jobName: name, bullmqJobId, status: claim.status },
      "Skipping already-terminal WhatsApp job",
    );
    return {
      skipped: true,
      status: claim.status,
      key: parseStoredKey(claim.record?.messageKey),
    };
  }

  let result = null;
  try {
    switch (name) {
      case "send-text":
        if (!data.text) throw new UnrecoverableError("Missing text content");
        result = await sendTextMessage(data.jid, toWhatsApp(data.text));
        break;

      case "send-media":
        result = await sendMedia(data, {
          sendImageMessage,
          sendVideoMessage,
          sendAudioMessage,
          sendDocumentMessage,
          sendMediaFromUrl,
        });
        break;

      case "send-album":
        if (!data.mediaPaths?.length) {
          throw new UnrecoverableError("Missing mediaPaths for album");
        }
        result = await sendMediaAlbum(
          data.jid,
          data.mediaPaths,
          toWhatsApp(data.caption || ""),
        );
        break;

      case "send-poll":
        if (!data.interactive) {
          throw new UnrecoverableError("Missing poll payload");
        }
        result = await sendPollMessage(data.jid, data.interactive);
        break;

      case "send-interactive":
        if (!data.interactive) {
          throw new UnrecoverableError("Missing interactive payload");
        }
        result = await sendInteractiveMessage(
          data.jid,
          data.type,
          data.interactive,
        );
        break;

      default:
        throw new UnrecoverableError(`Unknown job name: ${name}`);
    }
  } catch (error) {
    await releaseMessageClaim(bullmqJobId, attemptId).catch(() => {});
    throw error;
  }

  // Persist delivery immediately after WhatsApp accepts the message, before
  // non-fatal follow-ups or BullMQ's Redis ACK, so a crash-after-delivery
  // replay sees `completed` and skips instead of re-sending.
  await commitMessageDelivery(bullmqJobId, attemptId, result).catch((error) => {
    logger.error(
      { err: error, bullmqJobId },
      "Failed to persist delivered WhatsApp job state",
    );
  });

  // Mirror to any linked Telegram chats. Deliberately after the WhatsApp send
  // succeeded and deliberately non-fatal: a Telegram outage must not mark a
  // delivered WhatsApp message as failed.
  const { mirrorToTelegram } = await import("../services/messageMirror.js");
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
