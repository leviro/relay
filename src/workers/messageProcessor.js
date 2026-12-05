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
  DEFAULT_LEASE_MS,
  markMessageMirrored,
  releaseMessageClaim,
  renewMessageClaim,
  startLeaseHeartbeat,
} from "../services/deliveryLease.js";
import {
  parseStoredKey,
  processCampaignBatch,
  processRevision,
  sendMedia,
} from "./messageHelpers.js";

const logger = createLogger("message-processor");

async function mirrorDeliveredWhatsApp(name, data, bullmqJobId) {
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
  await markMessageMirrored(bullmqJobId).catch(() => {});
}

/**
 * Main job processor — called by BullMQ worker for each job
 * @param {import('bullmq').Job} job
 * @param {Object} _sock - Baileys socket instance
 * @param {import('ioredis').Redis} publisher - Redis for pub/sub
 * @param {{leaseMs?: number}} [options]
 */
export async function processMessageJob(job, _sock, publisher, options = {}) {
  const { name, data, id: bullmqJobId } = job;
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;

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
      { leaseMs },
    );
  }

  const attemptId = crypto.randomUUID();
  const claim = await claimMessageJob(bullmqJobId, attemptId, {
    attempts: (job.attemptsMade || 0) + 1,
    leaseMs,
  });
  if (claim.action === "skip") {
    if (claim.status === "cancelled") {
      logger.info(
        { jobName: name, bullmqJobId },
        "Skipping cancelled WhatsApp job",
      );
      return { skipped: true, status: "cancelled" };
    }
    logger.info(
      { jobName: name, bullmqJobId, status: claim.status },
      "Replaying post-delivery finalization for already-delivered WhatsApp job",
    );
    if (!claim.record?.mirroredAt) {
      await mirrorDeliveredWhatsApp(name, data, bullmqJobId);
    }
    return {
      skipped: true,
      alreadyDelivered: true,
      status: claim.status,
      finalized: Boolean(claim.record?.finalizedAt),
      key: parseStoredKey(claim.record?.messageKey),
    };
  }

  const heartbeat = claim.record
    ? startLeaseHeartbeat(
        () => renewMessageClaim(bullmqJobId, attemptId, { leaseMs }),
        { leaseMs },
      )
    : null;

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
    heartbeat?.stop();
    await releaseMessageClaim(bullmqJobId, attemptId).catch(() => {});
    try {
      if (error && typeof error === "object") error.claimAttemptId = attemptId;
    } catch {
      /* frozen error object */
    }
    throw error;
  } finally {
    heartbeat?.stop();
  }

  // Persist delivery immediately after WhatsApp accepts the message, strictly
  // under `attemptId` ownership, before non-fatal follow-ups or BullMQ ACK.
  await commitMessageDelivery(bullmqJobId, attemptId, result).catch((error) => {
    logger.error(
      { err: error, bullmqJobId },
      "Failed to persist delivered WhatsApp job state",
    );
  });

  // Mirror to any linked Telegram chats (non-fatal, stamped on completion so
  // a crash-after-delivery replay can complete it if missed without duplicating).
  await mirrorDeliveredWhatsApp(name, data, bullmqJobId);

  return result;
}
