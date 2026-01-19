/**
 * Message Queue System
 *
 * SQLite-backed job queue for reliable message delivery
 */

import { v4 as uuidv4 } from "uuid";
import { getDb } from "../database/index.js";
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
} from "./whatsapp.js";

const logger = createLogger("queue");

let processingInterval = null;
let isProcessing = false;

/**
 * Job status enum
 */
export const JobStatus = {
  PENDING: "pending",
  SCHEDULED: "scheduled",
  PROCESSING: "processing",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELLED: "cancelled",
};

/**
 * Message type enum
 */
export const MessageType = {
  TEXT: "text",
  IMAGE: "image",
  VIDEO: "video",
  AUDIO: "audio",
  DOCUMENT: "document",
};

/**
 * Add a job to the queue
 * @param {Object} options - Job options
 * @returns {Object} - Created job
 */
export function addJob({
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
  const db = getDb();
  const jobId = uuidv4();
  const normalizedJid = normalizeJid(jid);

  if (!normalizedJid) {
    throw new Error("Invalid JID provided");
  }

  const status = scheduleAt ? JobStatus.SCHEDULED : JobStatus.PENDING;

  db.prepare(
    `
    INSERT INTO message_queue (job_id, jid, type, text, media_path, media_url, caption, schedule_at, status, recurrence, ptt, max_attempts, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
  ).run(
    jobId,
    normalizedJid,
    type,
    text,
    mediaPath,
    mediaUrl,
    caption,
    scheduleAt,
    status,
    recurrence,
    ptt,
    config.queue.maxRetries,
    source,
  );

  logger.info(`Job ${jobId} added to queue (${type} to ${normalizedJid})`);

  return {
    job_id: jobId,
    jid: normalizedJid,
    type,
    status,
    schedule_at: scheduleAt,
    recurrence,
    ptt,
    source,
  };
}

/**
 * Handle recurrence for a completed job
 */
function handleRecurrence(job) {
  if (!job.recurrence) return;

  try {
    const db = getDb();
    let nextRun = new Date(); // Start from "now" instead of old schedule to prevent fast-catchup of missed jobs, OR strictly follow schedule.
    // If strict schedule is needed, parse job.schedule_at. But for simple recurrence, "next from now" is safer to avoid endless loops if server was down.
    // However, for a scheduler, usually we want "next from previous schedule".

    // Let's use current time as the base for the next interval to ensure we don't spam if the server was off for a month.
    // But we should respect the *time of day* of the original schedule if possible.

    // Simple implementation: Add interval to NOW.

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

    // Preserve the original scheduled time of day if it existed
    if (job.schedule_at) {
      const originalDate = new Date(job.schedule_at);
      nextRun.setHours(
        originalDate.getHours(),
        originalDate.getMinutes(),
        originalDate.getSeconds(),
      );

      // If simply setting hours makes it in the past (e.g. running late), add another interval?
      // For simplicity now, just use the computed date. If it's in the past, the scheduler will pick it up immediately.
      if (nextRun <= new Date()) {
        // Move to next interval again if we are already past it
        // This handles "catching up" logic decision. Let's just let it run immediately if it's "today" but earlier time.
      }
    }

    const nextJob = addJob({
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
      `Recurring job created: ${nextJob.jobId} for ${nextRun.toISOString()}`,
    );
  } catch (error) {
    logger.error("Error handling recurrence:", error);
  }
}

/**
 * Get job by ID
 */
export function getJob(jobId) {
  const db = getDb();
  return db.prepare("SELECT * FROM message_queue WHERE job_id = ?").get(jobId);
}

/**
 * Get all jobs with optional filters
 */
export function getJobs({ status = null, limit = 100, offset = 0 } = {}) {
  const db = getDb();

  let query = "SELECT * FROM message_queue";
  const params = [];

  if (status) {
    query += " WHERE status = ?";
    params.push(status);
  }

  query += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
  params.push(limit, offset);

  const jobs = db.prepare(query).all(...params);

  // Enrich jobs with contact names
  return jobs.map((job) => {
    const phoneNumber = job.jid ? job.jid.split("@")[0] : null;
    let contactName = null;

    // Try WhatsApp contacts first
    if (job.jid) {
      const waContact = db
        .prepare("SELECT name FROM contacts WHERE jid = ?")
        .get(job.jid);
      if (waContact?.name) {
        contactName = waContact.name;
      }
    }

    // Try local contacts if not found
    if (!contactName && phoneNumber) {
      const localContact = db
        .prepare(
          "SELECT name FROM local_contacts WHERE phone_number = ? OR phone_number LIKE ?",
        )
        .get(phoneNumber, `%${phoneNumber}`);
      if (localContact?.name) {
        contactName = localContact.name;
      }
    }

    return {
      ...job,
      recipient_name: contactName,
      recipient_phone: phoneNumber,
    };
  });
}

/**
 * Get pending jobs ready to process
 */
export function getPendingJobs() {
  const db = getDb();
  return db
    .prepare(
      `
    SELECT * FROM message_queue
    WHERE status IN ('pending', 'scheduled')
    AND (schedule_at IS NULL OR datetime(schedule_at) <= datetime('now'))
    AND attempts < max_attempts
    ORDER BY created_at ASC
    LIMIT 10
  `,
    )
    .all();
}

/**
 * Update job status
 */
export function updateJobStatus(jobId, status, error = null) {
  const db = getDb();
  db.prepare(
    `
    UPDATE message_queue
    SET status = ?, last_error = ?, updated_at = CURRENT_TIMESTAMP,
        processed_at = CASE WHEN ? IN ('completed', 'failed') THEN CURRENT_TIMESTAMP ELSE processed_at END
    WHERE job_id = ?
  `,
  ).run(status, error, status, jobId);
}

/**
 * Update job message key (for deletion support)
 */
export function updateMessageKey(jobId, messageKey) {
  const db = getDb();
  db.prepare(
    `
    UPDATE message_queue
    SET message_key = ?, updated_at = CURRENT_TIMESTAMP
    WHERE job_id = ?
  `,
  ).run(JSON.stringify(messageKey), jobId);
}

/**
 * Increment job attempts
 */
export function incrementAttempts(jobId) {
  const db = getDb();
  db.prepare(
    `
    UPDATE message_queue
    SET attempts = attempts + 1, updated_at = CURRENT_TIMESTAMP
    WHERE job_id = ?
  `,
  ).run(jobId);
}

/**
 * Cancel a job
 */
export function cancelJob(jobId) {
  const job = getJob(jobId);
  if (!job) {
    throw new Error("Job not found");
  }

  if (job.status === JobStatus.COMPLETED) {
    throw new Error("Cannot cancel completed job");
  }

  updateJobStatus(jobId, JobStatus.CANCELLED);
  logger.info(`Job ${jobId} cancelled`);
  return true;
}

/**
 * Delete a job
 */
export function deleteJob(jobId) {
  const db = getDb();
  const result = db
    .prepare("DELETE FROM message_queue WHERE job_id = ?")
    .run(jobId);
  return result.changes > 0;
}

/**
 * Mark a job's status as deleted from WhatsApp
 * @param {string} jobId - The job ID
 */
export function markStatusDeleted(jobId) {
  const db = getDb();
  db.prepare(
    `
    UPDATE message_queue
    SET status_deleted = 1, status_deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
    WHERE job_id = ?
  `,
  ).run(jobId);
  logger.info(`Job ${jobId} marked as status deleted`);
}

/**
 * Process a single job
 */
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

  // Update status to processing
  updateJobStatus(jobId, JobStatus.PROCESSING);
  incrementAttempts(jobId);

  try {
    // Check if WhatsApp is connected
    if (!isConnected()) {
      throw new Error("WhatsApp is not connected");
    }

    // Validate: Documents are not allowed for status
    if (jid === "status@broadcast" && type === MessageType.DOCUMENT) {
      throw new Error(
        "Documents cannot be sent as status. Only text, image, video, and audio are supported.",
      );
    }

    let result = null;

    // Send message based on type
    switch (type) {
      case MessageType.TEXT:
        if (!text) throw new Error("Text content is required");
        result = await sendTextMessage(jid, text);
        break;

      case MessageType.IMAGE:
        if (mediaUrl) {
          result = await sendMediaFromUrl(
            jid,
            "image",
            mediaUrl,
            caption || text || "",
          );
        } else if (mediaPath) {
          result = await sendImageMessage(
            jid,
            mediaPath,
            caption || text || "",
          );
        } else {
          throw new Error("Image path or URL is required");
        }
        break;

      case MessageType.VIDEO:
        if (mediaUrl) {
          result = await sendMediaFromUrl(
            jid,
            "video",
            mediaUrl,
            caption || text || "",
          );
        } else if (mediaPath) {
          result = await sendVideoMessage(
            jid,
            mediaPath,
            caption || text || "",
          );
        } else {
          throw new Error("Video path or URL is required");
        }
        break;

      case MessageType.AUDIO:
        if (mediaUrl) {
          result = await sendMediaFromUrl(jid, "audio", mediaUrl);
        } else if (mediaPath) {
          result = await sendAudioMessage(jid, mediaPath, ptt);
        } else {
          throw new Error("Audio path or URL is required");
        }
        break;

      case MessageType.DOCUMENT:
        if (mediaPath) {
          result = await sendDocumentMessage(
            jid,
            mediaPath,
            caption || text || "",
          );
        } else {
          throw new Error("Document path is required");
        }
        break;

      default:
        throw new Error(`Unknown message type: ${type}`);
    }

    // Store message key for potential deletion (especially for status)
    if (result?.key) {
      updateMessageKey(jobId, result.key);
      logger.debug(`Stored message key for job ${jobId}`);
    }

    // Mark as completed
    updateJobStatus(jobId, JobStatus.COMPLETED);
    logger.info(`Job ${jobId} completed successfully`);

    // Cleanup media file after successful send
    if (mediaPath) {
      cleanupFile(mediaPath);
    }

    // Handle Recurrence
    handleRecurrence(job);
  } catch (error) {
    logger.error(
      { err: error, jobId },
      `Job ${jobId} failed: ${error.message}`,
    );

    // Check if max attempts reached
    const updatedJob = getJob(jobId);
    if (updatedJob.attempts >= updatedJob.max_attempts) {
      updateJobStatus(jobId, JobStatus.FAILED, error.message);
      logger.error(
        `Job ${jobId} marked as failed after ${updatedJob.attempts} attempts`,
      );

      // Cleanup media file after permanent failure
      if (mediaPath) {
        cleanupFile(mediaPath);
      }
    } else {
      // Requeue for retry
      updateJobStatus(jobId, JobStatus.PENDING, error.message);
      logger.info(
        `Job ${jobId} requeued for retry (attempt ${updatedJob.attempts}/${updatedJob.max_attempts})`,
      );
    }
  }
}

/**
 * Process pending jobs in the queue (with database-level locking)
 *
 * Security: Uses database transactions to atomically select and mark jobs
 * as processing, preventing race conditions where multiple instances might
 * process the same job simultaneously.
 */
async function processPendingJobs() {
  if (isProcessing) {
    logger.debug("Queue processor already running, skipping...");
    return;
  }

  isProcessing = true;

  try {
    const db = getDb();

    // Use database transaction to atomically select and lock jobs
    const jobs = db.transaction(() => {
      // Get pending jobs
      const pending = db
        .prepare(
          `
        SELECT * FROM message_queue
        WHERE status IN ('pending', 'scheduled')
        AND (schedule_at IS NULL OR datetime(schedule_at) <= datetime('now'))
        AND attempts < max_attempts
        ORDER BY created_at ASC
        LIMIT 10
      `,
        )
        .all();

      if (pending.length === 0) {
        return [];
      }

      // Immediately mark as processing to prevent other instances from picking them up
      const updateStmt = db.prepare(`
        UPDATE message_queue 
        SET status = 'processing', updated_at = CURRENT_TIMESTAMP
        WHERE job_id = ?
      `);

      for (const job of pending) {
        updateStmt.run(job.job_id);
      }

      return pending;
    })();

    if (jobs.length === 0) {
      logger.debug("No pending jobs to process");
      return;
    }

    logger.info(`Processing ${jobs.length} pending jobs...`);

    // Process jobs (already locked in database)
    for (const job of jobs) {
      await processJob(job);

      // Add 3s delay between jobs to avoid rate limiting
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  } catch (error) {
    logger.error({ err: error }, "Error processing queue");
  } finally {
    isProcessing = false;
  }
}

/**
 * Start the queue processor
 */
export function startQueueProcessor() {
  if (processingInterval) {
    logger.warn("Queue processor already running");
    return;
  }

  logger.info(
    `Starting queue processor (interval: ${config.queue.processIntervalMs}ms)`,
  );

  // Process immediately on start
  processPendingJobs();

  // Then process at regular intervals
  processingInterval = setInterval(
    processPendingJobs,
    config.queue.processIntervalMs,
  );
}

/**
 * Stop the queue processor
 */
export function stopQueueProcessor() {
  if (processingInterval) {
    clearInterval(processingInterval);
    processingInterval = null;
    logger.info("Queue processor stopped");
  }
}

/**
 * Get queue statistics
 */
export function getQueueStats() {
  const db = getDb();

  const stats = db
    .prepare(
      `
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
      SUM(CASE WHEN status = 'scheduled' THEN 1 ELSE 0 END) as scheduled,
      SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END) as processing,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
      SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled
    FROM message_queue
  `,
    )
    .get();

  return stats;
}

/**
 * Clean old completed/failed jobs
 * @param {number} daysOld - Delete jobs older than this many days
 */
export function cleanOldJobs(daysOld = 30) {
  const db = getDb();
  const result = db
    .prepare(
      `
    DELETE FROM message_queue
    WHERE status IN ('completed', 'failed', 'cancelled')
    AND datetime(processed_at) < datetime('now', '-' || ? || ' days')
  `,
    )
    .run(daysOld);

  logger.info(`Cleaned ${result.changes} old jobs`);
  return result.changes;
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
  JobStatus,
  MessageType,
};
