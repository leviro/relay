/**
 * Message Queue Service — MongoDB edition
 * Replaces the SQLite message_queue table with the MessageQueue model
 */

import { v4 as uuidv4 } from "uuid";
import { MessageQueue } from "../models/MessageQueue.js";
import { createLogger } from "../lib/logger.js";
import { config } from "../lib/config.js";
import { cleanupFile } from "../lib/fileCleanup.js";
import {
  isConnected,
  sendTextMessage,
  sendImageMessage,
  sendVideoMessage,
  sendAudioMessage,
  sendDocumentMessage,
  sendMediaFromUrl,
  normalizeJid,
  getContacts,
} from "./whatsapp.js";
import { Contact } from "../models/Contact.js";

const logger = createLogger("queue");

let processingInterval = null;
let isProcessing = false;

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
};

// ──────────────────────────────────────────────────────────────
// CRUD
// ──────────────────────────────────────────────────────────────

export async function addJob({
  jid,
  type = MessageType.TEXT,
  text = null,
  mediaPath = null,
  mediaUrl = null,
  caption = null,
  scheduleAt = null,
  recurrence = null,
  ptt = null,
  source = "dashboard",
}) {
  const jobId = uuidv4();
  const normalizedJid = normalizeJid(jid);
  if (!normalizedJid) throw new Error("Invalid JID provided");
  const status = scheduleAt ? JobStatus.SCHEDULED : JobStatus.PENDING;

  const doc = await MessageQueue.create({
    jobId,
    jid: normalizedJid,
    type,
    text,
    mediaPath,
    mediaUrl,
    caption,
    scheduleAt: scheduleAt ? new Date(scheduleAt) : null,
    status,
    recurrence,
    ptt: !!ptt,
    maxAttempts: config.queue?.maxRetries ?? 5,
    source,
  });

  logger.info(`Job ${jobId} added to queue (${type} to ${normalizedJid})`);
  return {
    job_id: doc.jobId,
    jid: normalizedJid,
    type,
    status,
    schedule_at: scheduleAt,
    recurrence,
    ptt,
    source,
  };
}

export async function getJob(jobId) {
  const doc = await MessageQueue.findOne({ jobId }).lean();
  return doc ? _normalize(doc) : null;
}

export async function getJobs({ status = null, limit = 100, offset = 0 } = {}) {
  const filter = status ? { status } : {};
  const docs = await MessageQueue.find(filter)
    .sort({ createdAt: -1 })
    .skip(offset)
    .limit(limit)
    .lean();

  // Enrich with contact names
  const waContacts = await getContacts();
  return Promise.all(
    docs.map(async (job) => {
      const norm = _normalize(job);
      const phoneNumber = job.jid?.split("@")[0];
      let contactName = null;

      // Try WA contact cache first
      const waC = waContacts.find((c) => c.jid === job.jid);
      if (waC?.name) {
        contactName = waC.name;
      }

      // Fallback to local MongoDB contacts
      if (!contactName && phoneNumber) {
        const local = await Contact.findOne({
          $or: [
            { phoneNumber },
            { phoneNumber: { $regex: phoneNumber + "$" } },
          ],
        }).lean();
        if (local?.name) contactName = local.name;
      }

      return {
        ...norm,
        recipient_name: contactName,
        recipient_phone: phoneNumber,
      };
    }),
  );
}

export async function getPendingJobs() {
  return (
    await MessageQueue.find({
      status: { $in: ["pending", "scheduled"] },
      $or: [{ scheduleAt: null }, { scheduleAt: { $lte: new Date() } }],
      $expr: { $lt: ["$attempts", "$maxAttempts"] },
    })
      .sort({ createdAt: 1 })
      .limit(10)
      .lean()
  ).map(_normalize);
}

export async function updateJobStatus(jobId, status, error = null) {
  const update = { status, lastError: error };
  if (["completed", "failed"].includes(status)) update.processedAt = new Date();
  await MessageQueue.updateOne({ jobId }, update);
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
  if (job.status === JobStatus.COMPLETED)
    throw new Error("Cannot cancel completed job");
  await updateJobStatus(jobId, JobStatus.CANCELLED);
  logger.info(`Job ${jobId} cancelled`);
  return true;
}

export async function deleteJob(jobId) {
  const result = await MessageQueue.deleteOne({ jobId });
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

async function handleRecurrence(job) {
  if (!job.recurrence) return;
  try {
    const nextRun = new Date();
    switch (job.recurrence.toLowerCase()) {
      case "daily":
        nextRun.setDate(nextRun.getDate() + 1);
        break;
      case "weekly":
        nextRun.setDate(nextRun.getDate() + 7);
        break;
      case "monthly":
        nextRun.setMonth(nextRun.getMonth() + 1);
        break;
      case "yearly":
        nextRun.setFullYear(nextRun.getFullYear() + 1);
        break;
      default:
        logger.warn(`Unknown recurrence pattern: ${job.recurrence}`);
        return;
    }
    if (job.schedule_at) {
      const orig = new Date(job.schedule_at);
      nextRun.setHours(orig.getHours(), orig.getMinutes(), orig.getSeconds());
    }
    const nextJob = await addJob({
      jid: job.jid,
      type: job.type,
      text: job.text,
      mediaPath: job.media_path,
      mediaUrl: job.media_url,
      caption: job.caption,
      scheduleAt: nextRun.toISOString(),
      recurrence: job.recurrence,
      ptt: job.ptt,
    });
    logger.info(
      `Recurring job created: ${nextJob.job_id} for ${nextRun.toISOString()}`,
    );
  } catch (error) {
    logger.error("Error handling recurrence:", error);
  }
}

async function processJob(job) {
  const {
    job_id: jobId,
    jid,
    type,
    text,
    media_path: mediaPath,
    media_url: mediaUrl,
    caption,
    ptt = false,
  } = job;
  logger.info(`Processing job ${jobId} (${type} to ${jid})`);
  await updateJobStatus(jobId, JobStatus.PROCESSING);
  await incrementAttempts(jobId);

  try {
    if (!isConnected()) throw new Error("WhatsApp is not connected");
    if (jid === "status@broadcast" && type === MessageType.DOCUMENT)
      throw new Error("Documents cannot be sent as status");

    let result = null;
    switch (type) {
      case MessageType.TEXT:
        if (!text) throw new Error("Text content is required");
        result = await sendTextMessage(jid, text);
        break;
      case MessageType.IMAGE:
        result = mediaUrl
          ? await sendMediaFromUrl(
              jid,
              "image",
              mediaUrl,
              caption || text || "",
            )
          : await sendImageMessage(jid, mediaPath, caption || text || "");
        break;
      case MessageType.VIDEO:
        result = mediaUrl
          ? await sendMediaFromUrl(
              jid,
              "video",
              mediaUrl,
              caption || text || "",
            )
          : await sendVideoMessage(jid, mediaPath, caption || text || "");
        break;
      case MessageType.AUDIO:
        result = mediaUrl
          ? await sendMediaFromUrl(jid, "audio", mediaUrl)
          : await sendAudioMessage(jid, mediaPath, ptt);
        break;
      case MessageType.DOCUMENT:
        if (!mediaPath) throw new Error("Document path is required");
        result = await sendDocumentMessage(
          jid,
          mediaPath,
          caption || text || "",
        );
        break;
      default:
        throw new Error(`Unknown message type: ${type}`);
    }

    if (result?.key) {
      await updateMessageKey(jobId, result.key);
    }
    await updateJobStatus(jobId, JobStatus.COMPLETED);
    logger.info(`Job ${jobId} completed successfully`);
    if (mediaPath) cleanupFile(mediaPath);
    await handleRecurrence(job);
  } catch (error) {
    logger.error(
      { err: error, jobId },
      `Job ${jobId} failed: ${error.message}`,
    );
    const updated = await getJob(jobId);
    if (updated && updated.attempts >= updated.max_attempts) {
      await updateJobStatus(jobId, JobStatus.FAILED, error.message);
      if (mediaPath) cleanupFile(mediaPath);
    } else {
      await updateJobStatus(jobId, JobStatus.PENDING, error.message);
    }
  }
}

async function processPendingJobs() {
  if (isProcessing) {
    logger.debug("Queue processor already running, skipping...");
    return;
  }
  isProcessing = true;
  try {
    // Atomic lock: mark as processing before running
    const pending = await MessageQueue.find({
      status: { $in: ["pending", "scheduled"] },
      $or: [{ scheduleAt: null }, { scheduleAt: { $lte: new Date() } }],
      $expr: { $lt: ["$attempts", "$maxAttempts"] },
    })
      .sort({ createdAt: 1 })
      .limit(10)
      .lean();

    if (pending.length === 0) {
      logger.debug("No pending jobs to process");
      return;
    }

    // Lock them atomically
    const jobIds = pending.map((j) => j.jobId);
    await MessageQueue.updateMany(
      { jobId: { $in: jobIds } },
      { status: "processing" },
    );

    logger.info(`Processing ${pending.length} pending jobs...`);
    for (const job of pending) {
      await processJob(_normalize(job));
      await new Promise((r) => setTimeout(r, 3000));
    }
  } catch (error) {
    logger.error({ err: error }, "Error processing queue");
  } finally {
    isProcessing = false;
  }
}

export function startQueueProcessor() {
  if (processingInterval) {
    logger.warn("Queue processor already running");
    return;
  }
  logger.info(
    `Starting queue processor (interval: ${config.queue?.processIntervalMs ?? 10000}ms)`,
  );
  processPendingJobs();
  processingInterval = setInterval(
    processPendingJobs,
    config.queue?.processIntervalMs ?? 10000,
  );
}

export function stopQueueProcessor() {
  if (processingInterval) {
    clearInterval(processingInterval);
    processingInterval = null;
    logger.info("Queue processor stopped");
  }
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
  return docs.map(_normalize);
}

export async function rescheduleJob(jobId, newScheduleAt) {
  const result = await MessageQueue.updateOne(
    { jobId },
    { scheduleAt: new Date(newScheduleAt), status: JobStatus.SCHEDULED },
  );
  return result.modifiedCount > 0;
}

// ──────────────────────────────────────────────────────────────
// Internal helper: map MongoDB doc fields to legacy snake_case API
// ──────────────────────────────────────────────────────────────
function _normalize(doc) {
  if (!doc) return null;
  return {
    ...doc,
    id: doc._id?.toString(),
    job_id: doc.jobId,
    media_path: doc.mediaPath,
    media_url: doc.mediaUrl,
    schedule_at: doc.scheduleAt,
    max_attempts: doc.maxAttempts,
    last_error: doc.lastError,
    message_key: doc.messageKey,
    status_deleted: doc.statusDeleted,
    status_deleted_at: doc.statusDeletedAt,
    processed_at: doc.processedAt,
    created_at: doc.createdAt,
    updated_at: doc.updatedAt,
  };
}

export default {
  addJob,
  getJob,
  getJobs,
  getPendingJobs,
  updateJobStatus,
  updateMessageKey,
  markStatusDeleted,
  cancelJob,
  deleteJob,
  startQueueProcessor,
  stopQueueProcessor,
  getQueueStats,
  cleanOldJobs,
  getUpcomingScheduledJobs,
  rescheduleJob,
  JobStatus,
  MessageType,
};
