/**
 * Worker-Level Delivery Lease & Post-Send Persistence
 *
 * Provides atomic lease acquisition and immediate post-delivery persistence
 * for WhatsApp, Telegram, and Campaign sends so BullMQ retries, stalled-job
 * takeovers, and crash-after-delivery replays do not duplicate messages.
 *
 * Delivery semantics (honest protocol boundary):
 * - **Prevents duplicate sends** on concurrent worker races (active lease
 *   blocks a second attempt), cancelled jobs, and crash-after-delivery where
 *   MongoDB persisted `deliveredAt`/`status: "completed"` before Redis ACKed
 *   the BullMQ job.
 * - **Reclaims safely** after a crash *before* delivery once `claimLeaseUntil`
 *   expires (or immediately on a thrown send error via `release*Claim`).
 * - **At-least-once boundary**: neither WhatsApp (Baileys) nor Telegram offers
 *   client-supplied server-side idempotency keys. If the worker crashes *after*
 *   the provider accepts the network write and *before* MongoDB commits
 *   `deliveredAt`, a subsequent retry after lease expiry cannot prove delivery
 *   and will re-send.
 */

import { UnrecoverableError } from "bullmq";
import { CampaignRecipient } from "../models/CampaignRecipient.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { TelegramMessage } from "../models/TelegramMessage.js";

/** Default claim lease duration — aligned with BullMQ worker lockDuration. */
export const DEFAULT_LEASE_MS = 60_000;

/** `$unset` fragment shared by status transitions to clear lease fields. */
export const CLEAR_LEASE = { claimAttemptId: "", claimLeaseUntil: "" };

/**
 * Shared MongoDB filter + update for `mark*JobFailed` so a late failure never
 * overwrites a completed/cancelled record and always releases the lease.
 */
export function failedJobTransition(jobId, update, willRetry) {
  return {
    filter: {
      jobId: String(jobId),
      status: { $nin: ["completed", "cancelled"] },
    },
    mutation: willRetry
      ? { $set: update, $unset: { ...CLEAR_LEASE, processedAt: "" } }
      : { $set: { ...update, processedAt: new Date() }, $unset: CLEAR_LEASE },
  };
}

/**
 * Thrown when another worker currently holds an unexpired lease on the same
 * delivery record. Retryable by design: BullMQ backs off and re-checks once
 * the lease expires or the first worker commits delivery.
 */
export class DeliveryLeaseHeldError extends Error {
  /** @param {string} target */
  constructor(target) {
    super(`Delivery lease currently held for ${target}`);
    this.name = "DeliveryLeaseHeldError";
    this.code = "delivery_lease_held";
  }
}

/**
 * Detect BullMQ's UnrecoverableError (including across ESM/mock boundaries).
 *
 * @param {unknown} error
 * @returns {boolean}
 */
export function isUnrecoverableError(error) {
  return (
    error instanceof UnrecoverableError || error?.name === "UnrecoverableError"
  );
}

/**
 * Atomically claim a MessageQueue or TelegramMessage record for sending.
 *
 * @param {import("mongoose").Model} Model
 * @param {string} jobId
 * @param {string} attemptId
 * @param {{attempts?: number, leaseMs?: number, now?: Date}} [options]
 * @returns {Promise<{action: "send", record: object|null} | {action: "skip", status: string, record: object}>}
 */
async function claimQueueModel(
  Model,
  jobId,
  attemptId,
  { attempts = 1, leaseMs = DEFAULT_LEASE_MS, now = new Date() } = {},
) {
  const id = String(jobId);
  const leaseUntil = new Date(now.getTime() + leaseMs);

  const claimed = await Model.findOneAndUpdate(
    {
      jobId: id,
      $or: [
        { status: { $in: ["pending", "scheduled", "failed"] } },
        {
          status: "processing",
          $or: [{ claimLeaseUntil: null }, { claimLeaseUntil: { $lte: now } }],
        },
      ],
    },
    {
      $set: {
        status: "processing",
        attempts: Math.max(1, Number(attempts) || 1),
        lastError: null,
        claimAttemptId: attemptId,
        claimLeaseUntil: leaseUntil,
      },
      $unset: { processedAt: "" },
    },
    { returnDocument: "after", lean: true },
  );

  if (claimed) {
    return { action: "send", record: claimed };
  }

  const existing = await Model.findOne(
    { jobId: id },
    {
      status: 1,
      messageKey: 1,
      telegramMessageId: 1,
      deliveredAt: 1,
      claimLeaseUntil: 1,
    },
  ).lean();

  // Direct BullMQ job without a backing Mongo document (e.g. ad-hoc queue test).
  if (!existing) {
    return { action: "send", record: null };
  }

  if (existing.status === "completed" || existing.status === "cancelled") {
    return { action: "skip", status: existing.status, record: existing };
  }

  throw new DeliveryLeaseHeldError(id);
}

/**
 * Claim a WhatsApp MessageQueue record before calling Baileys.
 */
export function claimMessageJob(jobId, attemptId, options) {
  return claimQueueModel(MessageQueue, jobId, attemptId, options);
}

/**
 * Persist WhatsApp delivery immediately after Baileys acknowledges the send,
 * before non-fatal follow-ups (mirroring, pub/sub, webhooks) or BullMQ ACK.
 *
 * @param {string} jobId
 * @param {string} attemptId
 * @param {object|null} [result]
 */
export async function commitMessageDelivery(jobId, attemptId, result = null) {
  const now = new Date();
  const set = {
    status: "completed",
    lastError: null,
    deliveredAt: now,
    processedAt: now,
  };
  if (result?.key) set.messageKey = JSON.stringify(result.key);

  await MessageQueue.updateOne(
    {
      jobId: String(jobId),
      status: { $ne: "cancelled" },
      $or: [{ claimAttemptId: attemptId }, { claimAttemptId: null }],
    },
    {
      $set: set,
      $unset: { claimAttemptId: "", claimLeaseUntil: "" },
    },
  );
}

/**
 * Release a WhatsApp claim lease after a send throws so BullMQ retries can
 * re-acquire without waiting for lease expiry. Guarded by `claimAttemptId`.
 */
export async function releaseMessageClaim(jobId, attemptId) {
  await MessageQueue.updateOne(
    { jobId: String(jobId), claimAttemptId: attemptId, status: "processing" },
    { $unset: { claimAttemptId: "", claimLeaseUntil: "" } },
  );
}

/**
 * Claim a TelegramMessage record before calling Bot API / MTProto.
 */
export function claimTelegramJob(jobId, attemptId, options) {
  return claimQueueModel(TelegramMessage, jobId, attemptId, options);
}

/**
 * Persist Telegram delivery immediately after Telegram acknowledges the send,
 * before mirroring, pub/sub, or BullMQ ACK.
 */
export async function commitTelegramDelivery(jobId, attemptId, result = null) {
  const now = new Date();
  const messageId = result?.message_id ?? result?.messageId;
  const set = {
    status: "completed",
    lastError: null,
    deliveredAt: now,
    processedAt: now,
    ...(messageId ? { telegramMessageId: messageId } : {}),
  };

  await TelegramMessage.updateOne(
    {
      jobId: String(jobId),
      status: { $ne: "cancelled" },
      $or: [{ claimAttemptId: attemptId }, { claimAttemptId: null }],
    },
    {
      $set: set,
      $unset: { claimAttemptId: "", claimLeaseUntil: "" },
    },
  );
}

/**
 * Release a Telegram claim lease on send error. Guarded by `claimAttemptId`.
 */
export async function releaseTelegramClaim(jobId, attemptId) {
  await TelegramMessage.updateOne(
    { jobId: String(jobId), claimAttemptId: attemptId, status: "processing" },
    { $unset: { claimAttemptId: "", claimLeaseUntil: "" } },
  );
}

/**
 * Atomically claim a CampaignRecipient row before sending.
 *
 * @param {string} campaignId
 * @param {number} index
 * @param {string} attemptId
 * @param {{bullmqJobId?: string, leaseMs?: number, now?: Date}} [options]
 */
export async function claimCampaignRecipient(
  campaignId,
  index,
  attemptId,
  { bullmqJobId, leaseMs = DEFAULT_LEASE_MS, now = new Date() } = {},
) {
  const leaseUntil = new Date(now.getTime() + leaseMs);
  const set = {
    claimAttemptId: attemptId,
    claimLeaseUntil: leaseUntil,
    ...(bullmqJobId ? { bullmqJobId: String(bullmqJobId) } : {}),
  };

  const claimed = await CampaignRecipient.findOneAndUpdate(
    {
      campaignId,
      index,
      status: { $nin: ["sent", "failed"] },
      $or: [{ claimLeaseUntil: null }, { claimLeaseUntil: { $lte: now } }],
    },
    { $set: set },
    { returnDocument: "after", lean: true },
  );

  if (claimed) {
    return { action: "send", record: claimed };
  }

  const existing = await CampaignRecipient.findOne(
    { campaignId, index },
    { status: 1, sentAt: 1, messageKey: 1, claimLeaseUntil: 1 },
  ).lean();

  if (!existing) {
    return { action: "send", record: null };
  }

  if (existing.status === "sent" || existing.status === "failed") {
    return { action: "skip", status: existing.status, record: existing };
  }

  throw new DeliveryLeaseHeldError(`campaign:${campaignId}:${index}`);
}

/**
 * Release a CampaignRecipient lease when a send attempt throws.
 */
export async function releaseCampaignRecipientClaim(
  campaignId,
  index,
  attemptId,
) {
  await CampaignRecipient.updateOne(
    { campaignId, index, claimAttemptId: attemptId },
    { $unset: { claimAttemptId: "", claimLeaseUntil: "" } },
  );
}

export default {
  DEFAULT_LEASE_MS,
  DeliveryLeaseHeldError,
  isUnrecoverableError,
  claimMessageJob,
  commitMessageDelivery,
  releaseMessageClaim,
  claimTelegramJob,
  commitTelegramDelivery,
  releaseTelegramClaim,
  claimCampaignRecipient,
  releaseCampaignRecipientClaim,
};
