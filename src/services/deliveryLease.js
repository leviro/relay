/**
 * Worker-Level Delivery Lease, Renewal, & Post-Delivery Finalization
 *
 * Provides atomic lease acquisition, periodic renewal for long-running sends,
 * strict attempt-ownership enforcement across state transitions, and one-shot
 * post-delivery finalization.
 *
 * Honest delivery semantics (protocol boundary): neither WhatsApp (Baileys)
 * nor Telegram supports client-supplied server-side idempotency keys, so a
 * crash after provider acceptance and before MongoDB commits `deliveredAt`
 * remains at-least-once by protocol design.
 */

import {
  CLEAR_LEASE,
  completedJobFilter,
  DEFAULT_LEASE_MS,
  DeliveryLeaseHeldError,
  failedJobTransition,
  isDeliveryLeaseHeldError,
  isUnrecoverableError,
  startLeaseHeartbeat,
} from "../lib/leaseGuards.js";
import { CampaignRecipient } from "../models/CampaignRecipient.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { TelegramMessage } from "../models/TelegramMessage.js";

export {
  CLEAR_LEASE,
  completedJobFilter,
  DEFAULT_LEASE_MS,
  DeliveryLeaseHeldError,
  failedJobTransition,
  isDeliveryLeaseHeldError,
  isUnrecoverableError,
  startLeaseHeartbeat,
};

function resolveLean(query) {
  return typeof query?.lean === "function" ? query.lean() : query;
}

/**
 * Apply a guarded completed-job transition while never disturbing an active
 * lease held by another worker or resurrecting a cancelled row.
 */
export async function completeJobRecord(Model, jobId, extra = {}, opts = {}) {
  return resolveLean(
    Model.findOneAndUpdate(
      completedJobFilter(jobId, opts),
      {
        $set: {
          status: "completed",
          lastError: null,
          processedAt: new Date(),
          ...extra,
        },
        $unset: CLEAR_LEASE,
      },
      { returnDocument: "after", lean: true },
    ),
  );
}

/**
 * Apply a guarded failed-job transition while never disturbing an active lease
 * held by another worker (and ignoring `DeliveryLeaseHeldError`).
 */
export async function failJobRecord(
  Model,
  jobId,
  { error, attempts, willRetry, fallback = "Message failed", ...opts },
) {
  if (isDeliveryLeaseHeldError(error)) return null;
  const update = {
    status: willRetry ? "pending" : "failed",
    attempts: Math.max(1, Number(attempts) || 1),
    lastError: error?.message || String(error || fallback),
  };
  const { filter, mutation } = failedJobTransition(
    jobId,
    update,
    willRetry,
    opts,
  );
  return resolveLean(
    Model.findOneAndUpdate(filter, mutation, {
      returnDocument: "after",
      lean: true,
    }),
  );
}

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

  if (claimed) return { action: "send", record: claimed };

  const existing = await Model.findOne(
    { jobId: id },
    {
      status: 1,
      messageKey: 1,
      telegramMessageId: 1,
      deliveredAt: 1,
      mirroredAt: 1,
      finalizedAt: 1,
      claimLeaseUntil: 1,
    },
  ).lean();

  if (!existing) return { action: "send", record: null };
  if (existing.status === "completed" || existing.status === "cancelled") {
    return { action: "skip", status: existing.status, record: existing };
  }
  throw new DeliveryLeaseHeldError(id, existing.claimLeaseUntil);
}

async function renewQueueModel(
  Model,
  jobId,
  attemptId,
  { leaseMs = DEFAULT_LEASE_MS, now = new Date() } = {},
) {
  const res = await Model.updateOne(
    { jobId: String(jobId), status: "processing", claimAttemptId: attemptId },
    { $set: { claimLeaseUntil: new Date(now.getTime() + leaseMs) } },
  );
  return (res.modifiedCount ?? 0) > 0;
}

async function commitQueueDelivery(Model, jobId, attemptId, extraSet) {
  const now = new Date();
  const ownership = attemptId
    ? { claimAttemptId: attemptId }
    : { claimAttemptId: null };
  const res = await Model.updateOne(
    { jobId: String(jobId), status: { $ne: "cancelled" }, ...ownership },
    {
      $set: {
        status: "completed",
        lastError: null,
        deliveredAt: now,
        processedAt: now,
        ...extraSet,
      },
      $unset: CLEAR_LEASE,
    },
  );
  return { committed: (res.modifiedCount ?? 0) > 0 };
}

async function releaseQueueClaim(Model, jobId, attemptId) {
  const res = await Model.updateOne(
    { jobId: String(jobId), claimAttemptId: attemptId, status: "processing" },
    { $unset: CLEAR_LEASE },
  );
  return (res.modifiedCount ?? 0) > 0;
}

async function claimFinalizationFor(Model, jobId) {
  const id = String(jobId);
  const claimed = await Model.findOneAndUpdate(
    { jobId: id, status: "completed", finalizedAt: null },
    { $set: { finalizedAt: new Date() } },
    { returnDocument: "after", lean: true },
  );
  if (claimed) return { claimed: true, hasRecord: true, record: claimed };
  const existing = await Model.findOne(
    { jobId: id },
    { status: 1, finalizedAt: 1 },
  ).lean();
  if (!existing) return { claimed: true, hasRecord: false, record: null };
  return { claimed: false, hasRecord: true, record: existing };
}

async function markModelMirrored(Model, jobId) {
  await Model.updateOne(
    { jobId: String(jobId), mirroredAt: null },
    { $set: { mirroredAt: new Date() } },
  );
}

export const claimMessageJob = (id, a, o) =>
  claimQueueModel(MessageQueue, id, a, o);
export const renewMessageClaim = (id, a, o) =>
  renewQueueModel(MessageQueue, id, a, o);
export const commitMessageDelivery = (id, a, r = null) =>
  commitQueueDelivery(
    MessageQueue,
    id,
    a,
    r?.key ? { messageKey: JSON.stringify(r.key) } : {},
  );
export const releaseMessageClaim = (id, a) =>
  releaseQueueClaim(MessageQueue, id, a);
export const markMessageMirrored = (id) => markModelMirrored(MessageQueue, id);
export const claimMessageFinalization = (id) =>
  claimFinalizationFor(MessageQueue, id);

export const claimTelegramJob = (id, a, o) =>
  claimQueueModel(TelegramMessage, id, a, o);
export const renewTelegramClaim = (id, a, o) =>
  renewQueueModel(TelegramMessage, id, a, o);
export const commitTelegramDelivery = (id, a, r = null) => {
  const messageId = r?.message_id ?? r?.messageId;
  return commitQueueDelivery(
    TelegramMessage,
    id,
    a,
    messageId ? { telegramMessageId: messageId } : {},
  );
};
export const releaseTelegramClaim = (id, a) =>
  releaseQueueClaim(TelegramMessage, id, a);
export const markTelegramMirrored = (id) =>
  markModelMirrored(TelegramMessage, id);
export const claimTelegramFinalization = (id) =>
  claimFinalizationFor(TelegramMessage, id);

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
  if (claimed) return { action: "send", record: claimed };

  const existing = await CampaignRecipient.findOne(
    { campaignId, index },
    { status: 1, sentAt: 1, messageKey: 1, claimLeaseUntil: 1 },
  ).lean();
  if (!existing) return { action: "send", record: null };
  if (existing.status === "sent" || existing.status === "failed") {
    return { action: "skip", status: existing.status, record: existing };
  }
  throw new DeliveryLeaseHeldError(
    `campaign:${campaignId}:${index}`,
    existing.claimLeaseUntil,
  );
}

export async function renewCampaignRecipientClaim(
  campaignId,
  index,
  attemptId,
  { leaseMs = DEFAULT_LEASE_MS, now = new Date() } = {},
) {
  const res = await CampaignRecipient.updateOne(
    {
      campaignId,
      index,
      status: { $nin: ["sent", "failed"] },
      claimAttemptId: attemptId,
    },
    { $set: { claimLeaseUntil: new Date(now.getTime() + leaseMs) } },
  );
  return (res.modifiedCount ?? 0) > 0;
}

export async function releaseCampaignRecipientClaim(
  campaignId,
  index,
  attemptId,
) {
  const res = await CampaignRecipient.updateOne(
    { campaignId, index, claimAttemptId: attemptId },
    { $unset: CLEAR_LEASE },
  );
  return (res.modifiedCount ?? 0) > 0;
}
