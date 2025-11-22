/**
 * Scheduler Worker
 *
 * Background worker for processing scheduled messages
 */

import cron from 'node-cron';
import { getDb } from '../database/index.js';
import { createLogger } from '../lib/logger.js';

const logger = createLogger('scheduler');

let schedulerTask = null;

/**
 * Check and process scheduled messages
 */
async function processScheduledMessages() {
  try {
    const db = getDb();

    // Find scheduled messages that are due
    const dueMessages = db.prepare(`
      SELECT * FROM message_queue
      WHERE status = 'scheduled'
      AND datetime(schedule_at) <= datetime('now')
    `).all();

    if (dueMessages.length === 0) {
      return;
    }

    logger.info(`Found ${dueMessages.length} scheduled messages ready for processing`);

    // Update status to pending so queue processor picks them up
    const updateStmt = db.prepare(`
      UPDATE message_queue
      SET status = 'pending', updated_at = CURRENT_TIMESTAMP
      WHERE job_id = ?
    `);

    for (const message of dueMessages) {
      updateStmt.run(message.job_id);
      logger.info(`Scheduled message ${message.job_id} moved to pending`);
    }

  } catch (error) {
    logger.error('Error processing scheduled messages:', error);
  }
}

/**
 * Start the scheduler worker
 * Runs every minute to check for due scheduled messages
 */
export function startScheduler() {
  if (schedulerTask) {
    logger.warn('Scheduler already running');
    return;
  }

  logger.info('Starting scheduler worker...');

  // Run every minute
  schedulerTask = cron.schedule('* * * * *', processScheduledMessages, {
    scheduled: true,
    timezone: 'UTC',
  });

  // Also run immediately on start
  processScheduledMessages();

  logger.info('Scheduler worker started (runs every minute)');
}

/**
 * Stop the scheduler worker
 */
export function stopScheduler() {
  if (schedulerTask) {
    schedulerTask.stop();
    schedulerTask = null;
    logger.info('Scheduler worker stopped');
  }
}

/**
 * Get upcoming scheduled messages
 * @param {number} limit - Maximum number of messages to return
 */
export function getUpcomingScheduled(limit = 10) {
  const db = getDb();
  return db.prepare(`
    SELECT * FROM message_queue
    WHERE status = 'scheduled'
    AND datetime(schedule_at) > datetime('now')
    ORDER BY schedule_at ASC
    LIMIT ?
  `).all(limit);
}

/**
 * Reschedule a message
 * @param {string} jobId - Job ID to reschedule
 * @param {string} newScheduleAt - New schedule time (ISO format)
 */
export function rescheduleMessage(jobId, newScheduleAt) {
  const db = getDb();

  const job = db.prepare('SELECT * FROM message_queue WHERE job_id = ?').get(jobId);

  if (!job) {
    throw new Error('Job not found');
  }

  if (job.status === 'completed') {
    throw new Error('Cannot reschedule completed job');
  }

  if (job.status === 'processing') {
    throw new Error('Cannot reschedule job in progress');
  }

  db.prepare(`
    UPDATE message_queue
    SET schedule_at = ?, status = 'scheduled', updated_at = CURRENT_TIMESTAMP
    WHERE job_id = ?
  `).run(newScheduleAt, jobId);

  logger.info(`Job ${jobId} rescheduled to ${newScheduleAt}`);

  return db.prepare('SELECT * FROM message_queue WHERE job_id = ?').get(jobId);
}

/**
 * Get scheduled messages count by date
 */
export function getScheduledCountByDate() {
  const db = getDb();
  return db.prepare(`
    SELECT
      date(schedule_at) as date,
      COUNT(*) as count
    FROM message_queue
    WHERE status = 'scheduled'
    GROUP BY date(schedule_at)
    ORDER BY date ASC
  `).all();
}

export default {
  startScheduler,
  stopScheduler,
  getUpcomingScheduled,
  rescheduleMessage,
  getScheduledCountByDate,
};
