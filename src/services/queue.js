/**
 * Message Queue Service
 *
 * The MongoDB record of every send — what the dashboard lists — kept beside
 * the BullMQ job that actually delivers it.
 */

import { v4 as uuidv4, v5 as uuidv5 } from "uuid";
import {
  CAMPAIGN_JOB_PROJECTION,
  JOB_PROJECTION,
  toCampaignJobDtoList,
  toJobDto,
  toJobDtoList,
  toTelegramJobDtoList,
} from "../dto/index.js";
import { TELEGRAM_JOB_PROJECTION } from "../dto/job.js";
import { config } from "../lib/config.js";
import { optionalDate, requireDate } from "../lib/dates.js";
import { cleanupFiles } from "../lib/fileCleanup.js";
import { normalizeJid } from "../lib/jid.js";
import { createLogger } from "../lib/logger.js";
import { getNextOccurrence, normalizeRecurrence } from "../lib/recurrence.js";
import { Campaign } from "../models/Campaign.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { TelegramMessage } from "../models/TelegramMessage.js";
import { CLEAR_LEASE, failedJobTransition } from "./deliveryLease.js";
import { getRecipientNameMap, recipientPhone } from "./recipientDirectory.js";

const logger = createLogger("queue");

export const JobStatus = {
  PENDING: "pending",
  SCHEDULED: "scheduled",
  PROCESSING: "processing",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELLED: "cancelled",
};

export const MessageType = {
  TEXT: "text",
  IMAGE: "image",
  VIDEO: "video",
  AUDIO: "audio",
  DOCUMENT: "document",
  ALBUM: "album",
};

async function enqueuePersistedJob(record) {
  const { addStoredMessageJob } = await import("../queues/messageQueue.js");
  return addStoredMessageJob(record);
}

function cleanupJobMedia(job) {
  cleanupFiles(
    [
      job?.mediaPath || job?.media_path,
      ...(job?.mediaPaths || job?.media_paths || []),
    ].filter(Boolean),
  );
}

// ──────────────────────────────────────────────────────────────
// CRUD
// ──────────────────────────────────────────────────────────────

export async function addJob({
  jobId = uuidv4(),
  jid,
  type = MessageType.TEXT,
  text = null,
  mediaPath = null,
  mediaPaths = [],
  mediaUrl = null,
  galleryItemIds = [],
  caption = null,
  interactive = null,
  scheduleAt = null,
  recurrence = null,
  ptt = null,
  source = "dashboard",
  seriesId = null,
  parentJobId = null,
  recurrenceAnchor = null,
}) {
  const normalizedJid = normalizeJid(jid);
  if (!normalizedJid) throw new Error("Invalid JID provided");
  const normalizedRecurrence = normalizeRecurrence(recurrence);
  const normalizedScheduleAt = optionalDate(scheduleAt, "schedule time");
  const status = normalizedScheduleAt ? JobStatus.SCHEDULED : JobStatus.PENDING;
  const effectiveSeriesId = normalizedRecurrence ? seriesId || jobId : null;
  const effectiveRecurrenceAnchor = normalizedRecurrence
    ? requireDate(
        recurrenceAnchor || normalizedScheduleAt || Date.now(),
        "recurrence anchor",
      )
    : null;

  const doc = await MessageQueue.create({
    jobId,
    jid: normalizedJid,
    type,
    galleryItemIds,
    text,
    mediaPath,
    mediaPaths,
    mediaUrl,
    caption,
    interactive,
    scheduleAt: normalizedScheduleAt,
    status,
    recurrence: normalizedRecurrence,
    recurrenceAnchor: effectiveRecurrenceAnchor,
    seriesId: effectiveSeriesId,
    parentJobId,
    ptt: !!ptt,
    maxAttempts: config.queue?.maxRetries ?? 5,
    source,
  });

  const record = doc.toObject ? doc.toObject() : doc;
  try {
    await enqueuePersistedJob(record);
  } catch (error) {
    await MessageQueue.updateOne(
      { jobId },
      {
        $set: {
          status: JobStatus.FAILED,
          lastError: `Queue handoff failed: ${error.message}`,
          processedAt: new Date(),
        },
      },
    );
    cleanupJobMedia(record);
    throw error;
  }

  logger.info(`Job ${jobId} added to queue (${type} to ${normalizedJid})`);
  return toJobDto(record);
}

export async function getJob(jobId) {
  const doc = await MessageQueue.findOne({ jobId }, JOB_PROJECTION).lean();
  return toJobDto(doc);
}

/**
 * One job by id, from whichever platform holds it, shaped like a queue row.
 *
 * The list views hand a whole DTO to the details dialog and the action menu
 * because they already have one. The calendar does not: its events are a
 * summary projection built for drawing a month, so a card there could show a
 * time and a name and nothing else — no id to copy, no error text, and none of
 * the verbs the same message accepts one screen over. This is the read that
 * closes that gap, and it resolves the recipient's name exactly as `getJobs`
 * does so the dialog says the same thing on both routes.
 *
 * @param {string} jobId
 * @returns {Promise<object|null>} a job DTO, or null when nothing holds that id
 */
export async function getUnifiedJob(jobId) {
  if (!jobId) return null;

  const doc = await MessageQueue.findOne({ jobId }, JOB_PROJECTION).lean();
  if (doc) {
    const names = await getRecipientNameMap([doc.jid]);
    return toJobDto(doc, {
      recipientName: names.get(doc.jid) ?? null,
      recipientPhone: recipientPhone(doc.jid),
    });
  }

  // Telegram second, and only on a miss: the two collections mint their ids
  // from the same generator, so a hit in the first is the answer.
  const telegram = await TelegramMessage.findOne(
    { jobId },
    TELEGRAM_JOB_PROJECTION,
  ).lean();
  return telegram ? toTelegramJobDtoList([telegram])[0] : null;
}

/**
 * The file a queued message is going to send, or null.
 *
 * A path and the message type, not a DTO: the caller is the media route, which
 * streams the bytes. The type comes with it because the route decides from it
 * whether the file may be rendered inline — that decision must not be made
 * from the file's own extension, which came from an upload.
 *
 * @param {string} jobId
 * @returns {Promise<{path: string, type: string}|null>} the stored path,
 *   unvalidated — the caller confirms it is still inside the uploads directory
 *   before opening it
 */
export async function getJobMediaPath(jobId) {
  if (!jobId) return null;

  const wa = await MessageQueue.findOne(
    { jobId },
    { mediaPath: 1, mediaPaths: 1, type: 1 },
  ).lean();
  if (wa) {
    const path = wa.mediaPath || wa.mediaPaths?.[0] || null;
    return path ? { path, type: wa.type ?? "document" } : null;
  }

  const telegram = await TelegramMessage.findOne(
    { jobId },
    { mediaPath: 1, type: 1 },
  ).lean();
  return telegram?.mediaPath
    ? { path: telegram.mediaPath, type: telegram.type ?? "document" }
    : null;
}

/**
 * Internal read that keeps the fields a DTO deliberately drops (the raw
 * WhatsApp `messageKey`), for callers that act on the job rather than render
 * it.
 *
 * @param {string} jobId
 * @returns {Promise<object|null>} a lean MessageQueue document
 */
export async function getJobRecord(jobId) {
  return MessageQueue.findOne({ jobId }).lean();
}

/**
 * One page of queue rows plus the matching total, so the queue page can render
 * real pagination instead of guessing whether another page exists.
 *
 * @param {{status?: string|null, limit?: number, offset?: number}} [options]
 * @returns {Promise<{jobs: object[], total: number}>}
 */
export async function getJobs({ status = null, limit = 100, offset = 0 } = {}) {
  const filter = status ? { status } : {};
  const [docs, total] = await Promise.all([
    MessageQueue.find(filter, JOB_PROJECTION)
      .sort({ createdAt: -1 })
      .skip(offset)
      .limit(limit)
      .lean(),
    MessageQueue.countDocuments(filter),
  ]);

  const recipientNames = await getRecipientNameMap(docs.map((job) => job.jid));
  return { jobs: toJobDtoList(docs, recipientNames, recipientPhone), total };
}

/**
 * Campaign lifecycle states, grouped by the job status they present as.
 *
 * The queue views filter by job status, and a campaign has its own vocabulary
 * ("running", "done"), so the mapping has to work in both directions: this is
 * the reverse of `CAMPAIGN_STATUS` in the DTO.
 */
const CAMPAIGN_JOB_STATUS = {
  draft: "pending",
  queued: "pending",
  running: "processing",
  paused: "pending",
  done: "completed",
  failed: "failed",
};

const CAMPAIGN_STATES_BY_JOB_STATUS = {
  pending: ["draft", "queued", "paused"],
  scheduled: ["queued"],
  processing: ["running"],
  completed: ["done"],
  failed: ["failed"],
};

/**
 * Campaigns as candidate rows for a queue view.
 *
 * A scheduled campaign is "scheduled" only while its start time is still in
 * the future — otherwise a queued campaign would appear under both filters.
 *
 * @param {{status?: string|null, platform?: string, limit?: number}} options
 * @returns {Promise<object[]>} lean Campaign documents
 */
function campaignFilter(status, platform) {
  const filter = {};
  if (platform === "whatsapp") filter.platform = { $ne: "telegram" };
  if (platform === "telegram") filter.platform = "telegram";
  if (!status) return filter;

  const states = CAMPAIGN_STATES_BY_JOB_STATUS[status];
  if (!states) return null;
  filter.status = { $in: states };
  if (status === "scheduled") filter.scheduledStartTime = { $gt: new Date() };
  if (status === "pending") {
    filter.$or = [
      { scheduledStartTime: null },
      { scheduledStartTime: { $lte: new Date() } },
    ];
  }
  return filter;
}

async function findCampaignRows({
  status = null,
  platform = "all",
  limit = 100,
}) {
  const filter = campaignFilter(status, platform);
  if (!filter) return [];
  return Campaign.find(filter, CAMPAIGN_JOB_PROJECTION)
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
}

async function countCampaignRows(status = null, platform = "all") {
  const filter = campaignFilter(status, platform);
  if (!filter) return 0;
  return Campaign.countDocuments(filter);
}

/**
 * WhatsApp and Telegram jobs live in two separate Mongo collections
 * (MessageQueue / TelegramMessage — Telegram runs on its own queue for
 * unrelated ban-safety/throughput reasons, see queues/telegramQueue.js), but
 * the Queue page shows them as one list. Rather than a `$unionWith`
 * aggregation, this fetches the top `offset + limit` rows from each
 * collection (already sorted desc by createdAt) and merges in memory —
 * provably enough candidates for any correct page, since the true page can
 * draw at most `offset + limit` rows from either source. Simpler than an
 * aggregation pipeline and, at this app's single-operator scale, no slower.
 *
 * @param {{status?: string|null, platform?: "all"|"whatsapp"|"telegram", limit?: number, offset?: number}} [options]
 * @returns {Promise<{jobs: object[], total: number}>}
 */
export async function getUnifiedJobs({
  status = null,
  platform = "all",
  limit = 100,
  offset = 0,
} = {}) {
  const filter = status ? { status } : {};

  // A single-platform filter can use exact DB-level pagination — only the
  // "all" case needs the merge-then-slice approach below.
  if (platform === "whatsapp") {
    const [{ jobs, total }, campaigns, campaignTotal] = await Promise.all([
      getJobs({ status, limit: limit + offset, offset: 0 }),
      findCampaignRows({ status, platform: "whatsapp", limit: limit + offset }),
      countCampaignRows(status, "whatsapp"),
    ]);
    const merged = [...jobs, ...toCampaignJobDtoList(campaigns)].sort(
      (a, b) => new Date(b.created_at) - new Date(a.created_at),
    );
    return {
      jobs: merged.slice(offset, offset + limit),
      total: total + campaignTotal,
    };
  }
  if (platform === "telegram") {
    const [docs, total, campaigns, campaignTotal] = await Promise.all([
      TelegramMessage.find(filter, TELEGRAM_JOB_PROJECTION)
        .sort({ createdAt: -1 })
        .limit(limit + offset)
        .lean(),
      TelegramMessage.countDocuments(filter),
      findCampaignRows({ status, platform: "telegram", limit: limit + offset }),
      countCampaignRows(status, "telegram"),
    ]);
    const merged = [
      ...toTelegramJobDtoList(docs),
      ...toCampaignJobDtoList(campaigns),
    ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return {
      jobs: merged.slice(offset, offset + limit),
      total: total + campaignTotal,
    };
  }

  const fetchDepth = offset + limit;
  const [
    waJobs,
    waTotal,
    telegramDocs,
    telegramTotal,
    campaigns,
    campaignTotal,
  ] = await Promise.all([
    MessageQueue.find(filter, JOB_PROJECTION)
      .sort({ createdAt: -1 })
      .limit(fetchDepth)
      .lean(),
    MessageQueue.countDocuments(filter),
    TelegramMessage.find(filter, TELEGRAM_JOB_PROJECTION)
      .sort({ createdAt: -1 })
      .limit(fetchDepth)
      .lean(),
    TelegramMessage.countDocuments(filter),
    findCampaignRows({ status, limit: fetchDepth }),
    countCampaignRows(status),
  ]);

  const recipientNames = await getRecipientNameMap(waJobs.map((j) => j.jid));
  const merged = [
    ...toJobDtoList(waJobs, recipientNames, recipientPhone),
    ...toTelegramJobDtoList(telegramDocs),
    ...toCampaignJobDtoList(campaigns),
  ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  return {
    jobs: merged.slice(offset, offset + limit),
    total: waTotal + telegramTotal + campaignTotal,
  };
}

export async function updateJobStatus(jobId, status, error = null) {
  const update = { status, lastError: error };
  const terminal = ["completed", "failed", "cancelled"].includes(status);
  await MessageQueue.updateOne(
    { jobId },
    terminal
      ? { $set: { ...update, processedAt: new Date() } }
      : { $set: update, $unset: { processedAt: "" } },
  );
}

export async function updateMessageKey(jobId, messageKey) {
  await MessageQueue.updateOne(
    { jobId },
    { messageKey: JSON.stringify(messageKey) },
  );
}

export async function incrementAttempts(jobId) {
  await MessageQueue.updateOne({ jobId }, { $inc: { attempts: 1 } });
}

export async function cancelJob(jobId) {
  const job = await getJob(jobId);
  if (!job) throw new Error("Job not found");
  if ([JobStatus.PROCESSING, JobStatus.COMPLETED].includes(job.status)) {
    throw new Error(`Cannot cancel a ${job.status} job`);
  }
  const { removeStoredMessageJob } = await import("../queues/messageQueue.js");
  const removed = await removeStoredMessageJob(jobId);
  try {
    await updateJobStatus(jobId, JobStatus.CANCELLED);
  } catch (error) {
    if (removed) {
      await enqueuePersistedJob(job).catch((rollbackError) => {
        logger.error(
          { err: rollbackError, jobId },
          "Failed to restore BullMQ job after cancellation rollback",
        );
      });
    }
    throw error;
  }
  cleanupJobMedia(job);
  logger.info(`Job ${jobId} cancelled`);
  return true;
}

export async function deleteJob(jobId) {
  const job = await getJob(jobId);
  if (!job) return false;
  if (job.status === JobStatus.PROCESSING) {
    throw new Error("Cannot delete a job while it is processing");
  }
  const { removeStoredMessageJob } = await import("../queues/messageQueue.js");
  const removed = await removeStoredMessageJob(jobId);
  let result;
  try {
    result = await MessageQueue.deleteOne({ jobId });
  } catch (error) {
    if (removed) {
      await enqueuePersistedJob(job).catch((rollbackError) => {
        logger.error(
          { err: rollbackError, jobId },
          "Failed to restore BullMQ job after deletion rollback",
        );
      });
    }
    throw error;
  }
  if (
    result.deletedCount > 0 &&
    !(job.recurrence && job.status === JobStatus.COMPLETED)
  ) {
    cleanupJobMedia(job);
  }
  return result.deletedCount > 0;
}

export async function markStatusDeleted(jobId) {
  await MessageQueue.updateOne(
    { jobId },
    { statusDeleted: true, statusDeletedAt: new Date() },
  );
  logger.info(`Job ${jobId} marked as status deleted`);
}

// ──────────────────────────────────────────────────────────────
// Queue Processor
// ──────────────────────────────────────────────────────────────

export async function createNextRecurringJob(job, { now = new Date() } = {}) {
  if (!job?.recurrence) return null;

  const jobId = job.jobId || job.job_id;
  const seriesId = job.seriesId || job.series_id || jobId;
  const scheduleAt = job.scheduleAt || job.schedule_at || job.createdAt;
  const recurrenceAnchor =
    job.recurrenceAnchor || job.recurrence_anchor || scheduleAt;
  const nextRun = getNextOccurrence(job.recurrence, recurrenceAnchor, now);
  const nextJobId = uuidv5(`${seriesId}:${nextRun.toISOString()}`, uuidv5.URL);

  const existing = await MessageQueue.findOne({ jobId: nextJobId }).lean();
  if (existing) {
    await enqueuePersistedJob(existing);
    return toJobDto(existing);
  }

  const nextJob = await addJob({
    jobId: nextJobId,
    jid: job.jid,
    type: job.type,
    text: job.text,
    mediaPath: job.mediaPath || job.media_path,
    mediaPaths: job.mediaPaths || job.media_paths || [],
    mediaUrl: job.mediaUrl || job.media_url,
    caption: job.caption,
    scheduleAt: nextRun,
    recurrence: job.recurrence,
    ptt: job.ptt,
    source: job.source,
    seriesId,
    parentJobId: jobId,
    recurrenceAnchor,
  });
  logger.info(
    `Recurring job created: ${nextJob.job_id} for ${nextRun.toISOString()}`,
  );
  return nextJob;
}

export async function markBullJobActive(jobId, attempts) {
  await MessageQueue.updateOne(
    { jobId: String(jobId) },
    {
      $set: {
        status: JobStatus.PROCESSING,
        attempts: Math.max(1, Number(attempts) || 1),
        lastError: null,
      },
      $unset: { processedAt: "" },
    },
  );
}

export async function markBullJobCompleted(jobId, result = null) {
  const update = {
    status: JobStatus.COMPLETED,
    lastError: null,
    processedAt: new Date(),
  };
  if (result?.key) update.messageKey = JSON.stringify(result.key);

  const job = await MessageQueue.findOneAndUpdate(
    { jobId: String(jobId), status: { $ne: JobStatus.CANCELLED } },
    { $set: update, $unset: CLEAR_LEASE },
    { returnDocument: "after" },
  ).lean();
  if (job?.recurrence) {
    await createNextRecurringJob(job);
  } else if (job) {
    cleanupJobMedia(job);
  }
  return job;
}

export async function markBullJobFailed(jobId, error, attempts, willRetry) {
  const status = willRetry ? JobStatus.PENDING : JobStatus.FAILED;
  const update = {
    status,
    attempts: Math.max(1, Number(attempts) || 1),
    lastError: error?.message || String(error || "Message failed"),
  };
  const { filter, mutation } = failedJobTransition(jobId, update, willRetry);
  const job = await MessageQueue.findOneAndUpdate(filter, mutation, {
    returnDocument: "after",
  }).lean();
  if (!willRetry && job?.recurrence) {
    // A failed delivery is one failed occurrence, not an implicit cancellation
    // of the whole recurring series.
    await createNextRecurringJob(job);
  } else if (!willRetry && job) {
    cleanupJobMedia(job);
  }
  return job;
}

/** How many records one reconciliation query pulls at a time. */
const RECONCILE_BATCH_SIZE = 500;

/**
 * Every document matching `filter`, one batch at a time, in `_id` order.
 *
 * Keyset paging on `_id` rather than `skip`: an ObjectId already sorts by
 * creation time, it is unique so no record can straddle a page boundary, and a
 * reconciliation that restores jobs while it walks does not shift the window
 * under itself the way an offset would.
 *
 * @param {object} filter
 * @param {number} [batchSize]
 */
async function* eachQueueRecord(filter, batchSize = RECONCILE_BATCH_SIZE) {
  let after = null;
  for (;;) {
    const query = after ? { ...filter, _id: { $gt: after } } : filter;
    const batch = await MessageQueue.find(query)
      .sort({ _id: 1 })
      .limit(batchSize)
      .lean();

    for (const record of batch) yield record;

    if (batch.length < batchSize) return;
    after = batch.at(-1)?._id;
    // A projection without `_id` would page forever; stop rather than spin.
    if (!after) return;
  }
}

/** @param {unknown} value @returns {number} */
function timeValue(value) {
  const at = value ? new Date(value).getTime() : 0;
  return Number.isFinite(at) ? at : 0;
}

/**
 * Repair MongoDB/BullMQ drift before the worker starts consuming jobs. MongoDB
 * remains the dashboard record while BullMQ is the sole execution engine.
 *
 * **Every** active record, not the first page of them. This used to stop at
 * 1,000, which is fine on an ordinary restart and exactly wrong in the case it
 * exists for: after Redis is lost, the drift is the whole backlog. Anything
 * past the first thousand stayed visible in the dashboard, absent from BullMQ,
 * and was never picked up again — reconciliation runs once, at worker start.
 */
export async function reconcileBullMessageJobs({
  batchSize = RECONCILE_BATCH_SIZE,
} = {}) {
  const { addStoredMessageJob, inspectStoredMessageJob } = await import(
    "../queues/messageQueue.js"
  );
  const summary = {
    checked: 0,
    restored: 0,
    finalized: 0,
    recurringRestored: 0,
  };

  const active = {
    status: {
      $in: [JobStatus.PENDING, JobStatus.SCHEDULED, JobStatus.PROCESSING],
    },
  };
  for await (const record of eachQueueRecord(active, batchSize)) {
    summary.checked++;
    const queued = await inspectStoredMessageJob(record.jobId);
    if (!queued) {
      await addStoredMessageJob(record);
      summary.restored++;
      continue;
    }
    if (queued.state === "completed") {
      await markBullJobCompleted(record.jobId, queued.result);
      summary.finalized++;
    } else if (queued.state === "failed") {
      await markBullJobFailed(
        record.jobId,
        queued.failedReason,
        queued.attemptsMade,
        false,
      );
      summary.finalized++;
    }
  }

  // A worker can stop after MongoDB is marked terminal but before the next
  // occurrence is persisted. Repair the latest record of each series on boot.
  //
  // "Latest" is decided while scanning rather than by the query's sort order,
  // because paging and ordering cannot both be keyed on `_id`. One entry per
  // series — one per recurring schedule, not per occurrence — so this holds a
  // handful of documents however long the history is.
  //
  // The scan itself is bounded by the model's TTL index: terminal jobs are
  // pruned 30 days after `processedAt`, so this walks a month of occurrences
  // per schedule, once, at worker start.
  const latestBySeries = new Map();
  for await (const record of eachQueueRecord(
    { recurrence: { $ne: null } },
    batchSize,
  )) {
    const seriesId = record.seriesId || record.jobId;
    const incumbent = latestBySeries.get(seriesId);
    if (
      !incumbent ||
      timeValue(record.scheduleAt) > timeValue(incumbent.scheduleAt) ||
      (timeValue(record.scheduleAt) === timeValue(incumbent.scheduleAt) &&
        timeValue(record.createdAt) > timeValue(incumbent.createdAt))
    ) {
      latestBySeries.set(seriesId, record);
    }
  }
  for (const record of latestBySeries.values()) {
    if ([JobStatus.COMPLETED, JobStatus.FAILED].includes(record.status)) {
      await createNextRecurringJob(record);
      summary.recurringRestored++;
    }
  }

  logger.info(summary, "BullMQ message records reconciled");
  return summary;
}

export async function getQueueStats() {
  const result = await MessageQueue.aggregate([
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const stats = {
    total: 0,
    pending: 0,
    scheduled: 0,
    processing: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  for (const r of result) {
    stats[r._id] = r.count;
    stats.total += r.count;
  }
  return stats;
}

/**
 * Same shape as `getQueueStats`, combined across WhatsApp and Telegram.
 *
 * @returns {Promise<object>}
 */
export async function getUnifiedQueueStats() {
  const [waResult, telegramResult] = await Promise.all([
    MessageQueue.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    TelegramMessage.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
  ]);
  const stats = {
    total: 0,
    pending: 0,
    scheduled: 0,
    processing: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  for (const r of [...waResult, ...telegramResult]) {
    stats[r._id] = (stats[r._id] ?? 0) + r.count;
    stats.total += r.count;
  }
  // Campaigns are rows in these views too, so they have to be in the counts
  // the same views print above them — a list showing three campaigns over a
  // header reading "0 pending" is worse than not listing them at all.
  const campaignCounts = await Campaign.aggregate([
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  for (const row of campaignCounts) {
    const asJobStatus = CAMPAIGN_JOB_STATUS[row._id];
    if (!asJobStatus) continue;
    stats[asJobStatus] = (stats[asJobStatus] ?? 0) + row.count;
    stats.total += row.count;
  }
  return stats;
}

export async function cleanOldJobs(daysOld = 30) {
  const cutoff = new Date(Date.now() - daysOld * 24 * 60 * 60 * 1000);
  const result = await MessageQueue.deleteMany({
    status: { $in: ["completed", "failed", "cancelled"] },
    processedAt: { $lt: cutoff },
  });
  logger.info(`Cleaned ${result.deletedCount} old jobs`);
  return result.deletedCount;
}

// ──────────────────────────────────────────────────────────────
// Scheduler helpers (used by scheduler.js)
// ──────────────────────────────────────────────────────────────

export async function getUpcomingScheduledJobs(limit = 20) {
  const docs = await MessageQueue.find({
    status: "scheduled",
    scheduleAt: { $gte: new Date() },
  })
    .sort({ scheduleAt: 1 })
    .limit(limit)
    .lean();
  return toJobDtoList(docs);
}

export async function rescheduleJob(jobId, newScheduleAt) {
  const job = await MessageQueue.findOne({ jobId }).lean();
  if (!job) throw new Error("Job not found");
  if ([JobStatus.PROCESSING, JobStatus.COMPLETED].includes(job.status)) {
    throw new Error(`Cannot reschedule a ${job.status} job`);
  }

  const scheduleAt = requireDate(newScheduleAt, "schedule time");
  const updatedJob = {
    ...job,
    scheduleAt,
    ...(job.recurrence ? { recurrenceAnchor: scheduleAt } : {}),
    status: JobStatus.SCHEDULED,
    processedAt: null,
    lastError: null,
  };

  const { replaceStoredMessageJob } = await import("../queues/messageQueue.js");
  try {
    await replaceStoredMessageJob(updatedJob);
  } catch (error) {
    await enqueuePersistedJob(job).catch((rollbackError) => {
      logger.error(
        { err: rollbackError, jobId },
        "Failed to restore BullMQ job after reschedule handoff failure",
      );
    });
    throw error;
  }

  try {
    await MessageQueue.updateOne(
      { jobId },
      {
        $set: {
          scheduleAt,
          ...(job.recurrence ? { recurrenceAnchor: scheduleAt } : {}),
          status: JobStatus.SCHEDULED,
          lastError: null,
        },
        $unset: { processedAt: "" },
      },
    );
  } catch (error) {
    await replaceStoredMessageJob(job).catch((rollbackError) => {
      logger.error(
        { err: rollbackError, jobId },
        "Failed to roll back BullMQ reschedule",
      );
    });
    throw error;
  }
  return toJobDto(updatedJob);
}

export default {
  addJob,
  getJob,
  getJobRecord,
  getJobs,
  updateJobStatus,
  updateMessageKey,
  markBullJobActive,
  markBullJobCompleted,
  markBullJobFailed,
  reconcileBullMessageJobs,
  createNextRecurringJob,
  markStatusDeleted,
  cancelJob,
  deleteJob,
  getQueueStats,
  cleanOldJobs,
  getUpcomingScheduledJobs,
  rescheduleJob,
  JobStatus,
  MessageType,
};
