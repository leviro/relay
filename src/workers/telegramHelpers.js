/**
 * Telegram error classification, backoff extraction, and campaign-batch runner.
 *
 * Kept separate from `telegramProcessor.js` so each worker module stays focused
 * and well below the complexity budget.
 */

import crypto from "node:crypto";
import { CHANNELS } from "../events/channels.js";
import { createLogger } from "../lib/logger.js";
import { classifyTelegramError, retryDelayFor } from "../lib/telegramErrors.js";
import { updateRecipientStatus } from "../services/campaign.js";
import {
  claimCampaignRecipient,
  isUnrecoverableError,
  releaseCampaignRecipientClaim,
} from "../services/deliveryLease.js";

export { classifyTelegramError, retryDelayFor };

const logger = createLogger("telegram-processor");

/**
 * Process one Telegram campaign-batch job entry with atomic recipient lease.
 *
 * @param {import('bullmq').Job} job
 * @param {(params: object) => Promise<{messageId: number|undefined}>} sendCampaignMessage
 * @param {import('ioredis').Redis} [publisher]
 */
export async function processTelegramCampaignBatch(
  job,
  sendCampaignMessage,
  publisher,
) {
  const {
    campaignId,
    recipientIndex,
    chatId,
    name: recipientName,
    identity,
  } = job.data;
  const bullmqJobId = job.id;
  const attemptId = crypto.randomUUID();

  const claim = await claimCampaignRecipient(
    campaignId,
    recipientIndex,
    attemptId,
    { bullmqJobId },
  );
  if (claim.action === "skip") {
    logger.info(
      { campaignId, recipientIndex, bullmqJobId, status: claim.status },
      "Skipping already-terminal Telegram campaign recipient",
    );
    return { skipped: true, status: claim.status };
  }

  try {
    const result = await sendCampaignMessage({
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
    await releaseCampaignRecipientClaim(
      campaignId,
      recipientIndex,
      attemptId,
    ).catch(() => {});

    const classified = classifyTelegramError(err);
    const maxAttempts = job.opts.attempts || 1;
    const willRetry =
      !isUnrecoverableError(classified) && job.attemptsMade + 1 < maxAttempts;
    const campaign = willRetry
      ? null
      : await updateRecipientStatus(campaignId, recipientIndex, "failed", {
          error: classified.message,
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
          lastError: classified.message,
        }),
      );
    }

    throw classified;
  }
}
