/**
 * Message Queue System
 *
 * SQLite-backed job queue for reliable message delivery
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/index.js';
import { createLogger } from '../lib/logger.js';
import { config } from '../lib/config.js';
import {
  isConnected,
  sendTextMessage,
  sendImageMessage,
  sendVideoMessage,
  sendAudioMessage,
  sendMediaFromUrl,
  normalizeJid,
} from './whatsapp.js';

const logger = createLogger('queue');

let processingInterval = null;
let isProcessing = false;

/**
 * Job status enum
 */
export const JobStatus = {
  PENDING: 'pending',
  SCHEDULED: 'scheduled',
  PROCESSING: 'processing',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
};

/**
 * Message type enum
 */
export const MessageType = {
  TEXT: 'text',
  IMAGE: 'image',
  VIDEO: 'video',
  AUDIO: 'audio',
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
}) {
  const db = getDb();
  const jobId = uuidv4();
  const normalizedJid = normalizeJid(jid);

  if (!normalizedJid) {
    throw new Error('Invalid JID provided');
  }

  const status = scheduleAt ? JobStatus.SCHEDULED : JobStatus.PENDING;

  db.prepare(`
    INSERT INTO message_queue (job_id, jid, type, text, media_path, media_url, caption, schedule_at, status, max_attempts)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    jobId,
    normalizedJid,
    type,
    text,
    mediaPath,
    mediaUrl,
    caption,
    scheduleAt,
    status,
    config.queue.maxRetries
  );

  logger.info(`Job ${jobId} added to queue (${type} to ${normalizedJid})`);

  return {
    jobId,
    jid: normalizedJid,
    type,
    status,
    scheduleAt,
  };
}

/**
 * Get job by ID
 */
export function getJob(jobId) {
  const db = getDb();
  return db.prepare('SELECT * FROM message_queue WHERE job_id = ?').get(jobId);
}

/**
 * Get all jobs with optional filters
 */
export function getJobs({ status = null, limit = 100, offset = 0 } = {}) {
  const db = getDb();

  let query = 'SELECT * FROM message_queue';
  const params = [];

  if (status) {
    query += ' WHERE status = ?';
    params.push(status);
  }

  query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);

  return db.prepare(query).all(...params);
}

/**
 * Get pending jobs ready to process
 */
export function getPendingJobs() {
  const db = getDb();
  return db.prepare(`
    SELECT * FROM message_queue
    WHERE status IN ('pending', 'scheduled')
    AND (schedule_at IS NULL OR datetime(schedule_at) <= datetime('now'))
    AND attempts < max_attempts
    ORDER BY created_at ASC
    LIMIT 10
  `).all();
}

/**
 * Update job status
 */
export function updateJobStatus(jobId, status, error = null) {
  const db = getDb();
  db.prepare(`
    UPDATE message_queue
    SET status = ?, last_error = ?, updated_at = CURRENT_TIMESTAMP,
        processed_at = CASE WHEN ? IN ('completed', 'failed') THEN CURRENT_TIMESTAMP ELSE processed_at END
    WHERE job_id = ?
  `).run(status, error, status, jobId);
}

/**
 * Increment job attempts
 */
export function incrementAttempts(jobId) {
  const db = getDb();
  db.prepare(`
    UPDATE message_queue
    SET attempts = attempts + 1, updated_at = CURRENT_TIMESTAMP
    WHERE job_id = ?
  `).run(jobId);
}

/**
 * Cancel a job
 */
export function cancelJob(jobId) {
  const job = getJob(jobId);
  if (!job) {
    throw new Error('Job not found');
  }

  if (job.status === JobStatus.COMPLETED) {
    throw new Error('Cannot cancel completed job');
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
  const result = db.prepare('DELETE FROM message_queue WHERE job_id = ?').run(jobId);
  return result.changes > 0;
}

/**
 * Process a single job
 */
async function processJob(job) {
  const { job_id: jobId, jid, type, text, media_path: mediaPath, media_url: mediaUrl, caption } = job;

  logger.info(`Processing job ${jobId} (${type} to ${jid})`);

  // Update status to processing
  updateJobStatus(jobId, JobStatus.PROCESSING);
  incrementAttempts(jobId);

  try {
    // Check if WhatsApp is connected
    if (!isConnected()) {
      throw new Error('WhatsApp is not connected');
    }

    // Send message based on type
    switch (type) {
      case MessageType.TEXT:
        if (!text) throw new Error('Text content is required');
        await sendTextMessage(jid, text);
        break;

      case MessageType.IMAGE:
        if (mediaUrl) {
          await sendMediaFromUrl(jid, 'image', mediaUrl, caption || text || '');
        } else if (mediaPath) {
          await sendImageMessage(jid, mediaPath, caption || text || '');
        } else {
          throw new Error('Image path or URL is required');
        }
        break;

      case MessageType.VIDEO:
        if (mediaUrl) {
          await sendMediaFromUrl(jid, 'video', mediaUrl, caption || text || '');
        } else if (mediaPath) {
          await sendVideoMessage(jid, mediaPath, caption || text || '');
        } else {
          throw new Error('Video path or URL is required');
        }
        break;

      case MessageType.AUDIO:
        if (mediaUrl) {
          await sendMediaFromUrl(jid, 'audio', mediaUrl);
        } else if (mediaPath) {
          await sendAudioMessage(jid, mediaPath);
        } else {
          throw new Error('Audio path or URL is required');
        }
        break;

      default:
        throw new Error(`Unknown message type: ${type}`);
    }

    // Mark as completed
    updateJobStatus(jobId, JobStatus.COMPLETED);
    logger.info(`Job ${jobId} completed successfully`);

  } catch (error) {
    logger.error(`Job ${jobId} failed:`, error);

    // Check if max attempts reached
    const updatedJob = getJob(jobId);
    if (updatedJob.attempts >= updatedJob.max_attempts) {
      updateJobStatus(jobId, JobStatus.FAILED, error.message);
      logger.error(`Job ${jobId} marked as failed after ${updatedJob.attempts} attempts`);
    } else {
      // Requeue for retry
      updateJobStatus(jobId, JobStatus.PENDING, error.message);
      logger.info(`Job ${jobId} requeued for retry (attempt ${updatedJob.attempts}/${updatedJob.max_attempts})`);
    }
  }
}

/**
 * Process pending jobs in the queue
 */
async function processPendingJobs() {
  if (isProcessing) {
    logger.debug('Queue processor already running, skipping...');
    return;
  }

  isProcessing = true;

  try {
    const jobs = getPendingJobs();

    if (jobs.length === 0) {
      logger.debug('No pending jobs to process');
      return;
    }

    logger.info(`Processing ${jobs.length} pending jobs...`);

    for (const job of jobs) {
      await processJob(job);

      // Add small delay between jobs to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 1000));
    }

  } catch (error) {
    logger.error('Error processing queue:', error);
  } finally {
    isProcessing = false;
  }
}

/**
 * Start the queue processor
 */
export function startQueueProcessor() {
  if (processingInterval) {
    logger.warn('Queue processor already running');
    return;
  }

  logger.info(`Starting queue processor (interval: ${config.queue.processIntervalMs}ms)`);

  // Process immediately on start
  processPendingJobs();

  // Then process at regular intervals
  processingInterval = setInterval(processPendingJobs, config.queue.processIntervalMs);
}

/**
 * Stop the queue processor
 */
export function stopQueueProcessor() {
  if (processingInterval) {
    clearInterval(processingInterval);
    processingInterval = null;
    logger.info('Queue processor stopped');
  }
}

/**
 * Get queue statistics
 */
export function getQueueStats() {
  const db = getDb();

  const stats = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
      SUM(CASE WHEN status = 'scheduled' THEN 1 ELSE 0 END) as scheduled,
      SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END) as processing,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
      SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled
    FROM message_queue
  `).get();

  return stats;
}

/**
 * Clean old completed/failed jobs
 * @param {number} daysOld - Delete jobs older than this many days
 */
export function cleanOldJobs(daysOld = 30) {
  const db = getDb();
  const result = db.prepare(`
    DELETE FROM message_queue
    WHERE status IN ('completed', 'failed', 'cancelled')
    AND datetime(processed_at) < datetime('now', '-' || ? || ' days')
  `).run(daysOld);

  logger.info(`Cleaned ${result.changes} old jobs`);
  return result.changes;
}

export default {
  addJob,
  getJob,
  getJobs,
  getPendingJobs,
  updateJobStatus,
  cancelJob,
  deleteJob,
  startQueueProcessor,
  stopQueueProcessor,
  getQueueStats,
  cleanOldJobs,
  JobStatus,
  MessageType,
};
