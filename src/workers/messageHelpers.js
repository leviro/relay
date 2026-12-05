/**
 * WhatsApp message dispatch helpers (media, revisions, campaign batches).
 *
 * Kept separate from `messageProcessor.js` so each worker module stays small
 * and well below the complexity budget.
 */

import crypto from "node:crypto";
import { UnrecoverableError } from "bullmq";
import { CHANNELS } from "../events/channels.js";
import { createLogger } from "../lib/logger.js";
import { toWhatsApp } from "../lib/richText.js";
import { updateRecipientStatus } from "../services/campaign.js";
import {
  claimCampaignRecipient,
  DEFAULT_LEASE_MS,
  isUnrecoverableError,
  releaseCampaignRecipientClaim,
  renewCampaignRecipientClaim,
  startLeaseHeartbeat,
} from "../services/deliveryLease.js";

const logger = createLogger("message-processor");

export function parseStoredKey(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Rewrite or recall one already-delivered campaign message.
 *
 * @param {"edit-message"|"revoke-message"} name
 * @param {{campaignId: string, recipientIndex: number, jid: string,
 *   messageKey: object, text?: string}} data
 */
export async function processRevision(name, data) {
  const { deleteMessage, editMessage } = await import(
    "../services/whatsapp.js"
  );
  const { markRecipientRevision } = await import(
    "../services/messageRevisions.js"
  );

  if (!data.messageKey?.id) {
    throw new UnrecoverableError("Missing message key");
  }

  if (name === "revoke-message") {
    await deleteMessage(data.jid, data.messageKey);
    await markRecipientRevision(
      data.campaignId,
      data.recipientIndex,
      "revoked",
    );
    return { revoked: true };
  }

  if (!data.text) throw new UnrecoverableError("Missing replacement text");
  await editMessage(data.jid, data.messageKey, data.text);
  await markRecipientRevision(data.campaignId, data.recipientIndex, "edited");
  return { edited: true };
}

/**
 * Handle media dispatch by message type.
 */
export async function sendMedia(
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
      throw new UnrecoverableError(`Unknown media type: ${data.type}`);
  }
}

/**
 * Process one WhatsApp campaign-batch job entry with atomic recipient lease.
 */
export async function processCampaignBatch(
  job,
  data,
  senders,
  publisher,
  options = {},
) {
  const { campaignId, recipientIndex, jid, name: recipientName } = data;
  const bullmqJobId = job.id;
  const attemptId = crypto.randomUUID();
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;

  const claim = await claimCampaignRecipient(
    campaignId,
    recipientIndex,
    attemptId,
    { bullmqJobId, leaseMs },
  );
  if (claim.action === "skip") {
    logger.info(
      { campaignId, recipientIndex, bullmqJobId, status: claim.status },
      "Skipping already-terminal campaign recipient",
    );
    // Heal campaign counters / done transition if a previous worker crashed
    // between persisting the recipient outcome and updating Campaign.
    const { syncCampaignProgress } = await import(
      "../services/campaignSync.js"
    );
    await syncCampaignProgress(campaignId).catch(() => {});
    return {
      skipped: true,
      status: claim.status,
      key: parseStoredKey(claim.record?.messageKey),
    };
  }

  const heartbeat = claim.record
    ? startLeaseHeartbeat(
        () =>
          renewCampaignRecipientClaim(campaignId, recipientIndex, attemptId, {
            leaseMs,
          }),
        { leaseMs },
      )
    : null;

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
        result = await sendMedia(data, senders);
    }

    heartbeat?.stop();
    const campaign = await updateRecipientStatus(
      campaignId,
      recipientIndex,
      "sent",
      {
        sentAt: new Date(),
        bullmqJobId,
        claimAttemptId: attemptId,
        messageKey: result?.key ? JSON.stringify(result.key) : null,
      },
    );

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
    heartbeat?.stop();
    const maxAttempts = job.opts.attempts || 1;
    const willRetry =
      !isUnrecoverableError(err) && job.attemptsMade + 1 < maxAttempts;
    let campaign = null;
    if (willRetry) {
      await releaseCampaignRecipientClaim(
        campaignId,
        recipientIndex,
        attemptId,
      ).catch(() => {});
    } else {
      campaign = await updateRecipientStatus(
        campaignId,
        recipientIndex,
        "failed",
        {
          error: err.message,
          bullmqJobId,
          claimAttemptId: attemptId,
        },
      );
      await releaseCampaignRecipientClaim(
        campaignId,
        recipientIndex,
        attemptId,
      ).catch(() => {});
    }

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

    throw err;
  } finally {
    heartbeat?.stop();
  }
}
