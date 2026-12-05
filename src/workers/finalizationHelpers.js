/**
 * Worker post-delivery finalization & failure mirroring helpers.
 *
 * Extracted from `runtime.js` to keep worker orchestration compact and
 * directly testable:
 * - Replaying an already-delivered job completes pending side effects
 *   (recurring schedule creation, media cleanup, realtime pub/sub, webhooks,
 *   notifications) without re-sending or duplicating already-emitted events.
 * - `DeliveryLeaseHeldError` never invalidates the current lease owner or
 *   emits spurious failure alerts.
 */

import { CHANNELS } from "../events/channels.js";
import { NOTIFICATION_TYPES } from "../events/notificationEvents.js";
import { WEBHOOK_EVENTS } from "../events/webhookEvents.js";
import { createLogger } from "../lib/logger.js";
import {
  claimMessageFinalization,
  claimTelegramFinalization,
  isDeliveryLeaseHeldError,
} from "../services/deliveryLease.js";
import { notify } from "../services/notifications.js";
import { markBullJobCompleted, markBullJobFailed } from "../services/queue.js";
import {
  markTelegramJobCompleted,
  markTelegramJobFailed,
} from "../services/telegramMessages.js";
import { emitWebhookEvent } from "../services/webhooks.js";
import { willJobRetry } from "./workerHelpers.js";

const logger = createLogger("worker-runtime");

function mirrorsToMessageQueue(jobName) {
  return !["campaign-batch", "edit-message", "revoke-message"].includes(
    jobName,
  );
}

function recipientLabel(jid) {
  if (!jid) return "the recipient";
  const local = String(jid).split("@")[0];
  return jid.endsWith("@s.whatsapp.net") ? `+${local}` : local;
}

/**
 * Finalize a completed WhatsApp job (normal completion OR crash-after-delivery
 * replay). Cancelled jobs return immediately; already-finalized replays skip
 * duplicate pub/sub, webhook, and notification side effects.
 */
export async function handleMessageCompleted(job, result, publisher) {
  if (result?.skipped && result?.status === "cancelled") {
    logger.info(
      { jobId: job.id, name: job.name },
      "Skipped cancelled WhatsApp job",
    );
    return;
  }

  if (!mirrorsToMessageQueue(job.name)) {
    logger.info({ jobId: job.id, name: job.name }, "Job completed");
    return;
  }

  let persisted = null;
  try {
    persisted = await markBullJobCompleted(job.id, result);
  } catch (error) {
    logger.error(
      { err: error, jobId: job.id },
      "Failed to finalize completed job state",
    );
  }

  const fin = await claimMessageFinalization(job.id);
  if (!fin.claimed) {
    logger.info(
      { jobId: job.id, name: job.name },
      "Already-finalized WhatsApp job replay skipped duplicate side effects",
    );
    return;
  }

  logger.info(
    {
      jobId: job.id,
      name: job.name,
      replayed: Boolean(result?.alreadyDelivered),
    },
    "Job completed",
  );
  await publisher.publish(
    CHANNELS.JOB_COMPLETED,
    JSON.stringify({
      bullmqJobId: job.id,
      jobName: job.name,
      jid: job.data?.jid,
      source: job.data?.source || "dashboard",
    }),
  );
  await emitWebhookEvent(WEBHOOK_EVENTS.MESSAGE_SENT, {
    jobId: job.data?.mongoJobId || job.id,
    jid: job.data?.jid || null,
    type: job.data?.type || "text",
    messageId:
      result?.key?.id ||
      (persisted?.messageKey
        ? (() => {
            try {
              return JSON.parse(persisted.messageKey)?.id || null;
            } catch {
              return null;
            }
          })()
        : null),
    source: job.data?.source || "dashboard",
  });
  if (!job.data?.campaignId) {
    void notify({
      type: NOTIFICATION_TYPES.MESSAGE_SENT,
      title: "Message sent",
      body: `Delivered to ${recipientLabel(job.data?.jid)}.`,
      link: "/queue",
    });
  }
}

/**
 * Mirror a failed WhatsApp job while never disturbing another worker's active
 * delivery lease.
 */
export async function handleMessageFailed(job, error, publisher) {
  if (isDeliveryLeaseHeldError(error)) {
    logger.info(
      { jobId: job?.id, name: job?.name },
      "Ignoring lease-held deferral in WhatsApp failed handler",
    );
    return;
  }
  const attempts = job?.attemptsMade || 1;
  const willRetry = willJobRetry(job, error);
  if (job && mirrorsToMessageQueue(job.name)) {
    await markBullJobFailed(job.id, error, attempts, willRetry, {
      attemptId: error?.claimAttemptId,
    });
  }
  logger.error(
    { jobId: job?.id, name: job?.name, err: error, willRetry },
    "Job failed",
  );
  await publisher.publish(
    CHANNELS.JOB_FAILED,
    JSON.stringify({
      bullmqJobId: job?.id,
      jobName: job?.name,
      error: error.message,
      jid: job?.data?.jid,
      campaignId: job?.data?.campaignId,
      willRetry,
    }),
  );
  if (!willRetry) {
    await emitWebhookEvent(WEBHOOK_EVENTS.MESSAGE_FAILED, {
      jobId: job?.data?.mongoJobId || job?.id,
      jid: job?.data?.jid || null,
      type: job?.data?.type || "text",
      campaignId: job?.data?.campaignId || null,
      error: error.message,
      attempts,
    });
    void notify({
      type: NOTIFICATION_TYPES.MESSAGE_FAILED,
      title: "Message failed",
      body: `${recipientLabel(job?.data?.jid)}: ${error.message}`,
      link: "/queue?status=failed",
    });
  }
}

/**
 * Finalize a completed Telegram job (normal completion OR crash-after-delivery
 * replay).
 */
export async function handleTelegramCompleted(job, result, publisher) {
  if (result?.skipped && result?.status === "cancelled") {
    logger.info(
      { jobId: job.id, name: job.name },
      "Skipped cancelled Telegram job",
    );
    return;
  }
  if (job.name !== "campaign-batch") {
    const jobRecordId = job.data?.mongoJobId || job.id;
    await markTelegramJobCompleted(jobRecordId, result);
    const fin = await claimTelegramFinalization(jobRecordId);
    if (fin.claimed && result?.alreadyDelivered && publisher) {
      await publisher
        .publish(
          CHANNELS.TELEGRAM_JOB_COMPLETED,
          JSON.stringify({
            jobId: jobRecordId,
            chatId: job.data?.chatId,
            messageId: result?.messageId,
          }),
        )
        .catch(() => {});
    }
  }
  logger.info(
    {
      jobId: job.id,
      name: job.name,
      replayed: Boolean(result?.alreadyDelivered),
    },
    "Telegram job completed",
  );
}

/**
 * Mirror a failed Telegram job while never disturbing another worker's active
 * delivery lease.
 */
export async function handleTelegramFailed(job, error, publisher) {
  if (isDeliveryLeaseHeldError(error)) {
    logger.info(
      { jobId: job?.id, name: job?.name },
      "Ignoring lease-held deferral in Telegram failed handler",
    );
    return;
  }
  const attempts = job?.attemptsMade || 1;
  const willRetry = willJobRetry(job, error);
  if (job && job.name !== "campaign-batch") {
    await markTelegramJobFailed(
      job?.data?.mongoJobId || job?.id,
      error,
      attempts,
      willRetry,
      { attemptId: error?.claimAttemptId },
    );
  }
  logger.error(
    { jobId: job?.id, name: job?.name, err: error, willRetry },
    "Telegram job failed",
  );
  if (job?.name !== "campaign-batch") {
    await publisher.publish(
      CHANNELS.TELEGRAM_JOB_FAILED,
      JSON.stringify({
        jobId: job?.data?.mongoJobId || job?.id,
        chatId: job?.data?.chatId,
        error: error.message,
        willRetry,
      }),
    );
  }
}

export default {
  handleMessageCompleted,
  handleMessageFailed,
  handleTelegramCompleted,
  handleTelegramFailed,
};
