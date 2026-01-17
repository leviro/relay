/**
 * Scheduler Worker
 *
 * Background worker for processing scheduled messages
 */

import cron from "node-cron";
import { getDb } from "../database/index.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("scheduler");

let schedulerTask = null;

/**
 * Check and process scheduled messages (optimized with batch update)
 *
 * Performance: Uses a single UPDATE statement instead of looping through
 * individual messages, which is much faster when processing many scheduled
 * messages (e.g., 1000 messages: 10s → 0.1s).
 */
async function processScheduledMessages() {
  try {
    const db = getDb();

    // Use single UPDATE statement for all due messages (much faster)
    const result = db.transaction(() => {
      const updateResult = db
        .prepare(
          `
        UPDATE message_queue
        SET status = 'pending', updated_at = CURRENT_TIMESTAMP
        WHERE status = 'scheduled'
        AND datetime(schedule_at) <= datetime('now')
      `
        )
        .run();

      return updateResult.changes;
    })();

    if (result > 0) {
      logger.info(`Moved ${result} scheduled messages to pending`);
    }
  } catch (error) {
    logger.error({ err: error }, "Error processing scheduled messages");
  }
}

/**
 * Start the scheduler worker
 * Runs every minute to check for due scheduled messages
 */
export function startScheduler() {
  if (schedulerTask) {
    logger.warn("Scheduler already running");
    return;
  }

  logger.info("Starting scheduler worker...");

  // Run every minute
  schedulerTask = cron.schedule("* * * * *", processScheduledMessages, {
    scheduled: true,
    timezone: "UTC",
  });

  // Also run immediately on start
  processScheduledMessages();

  logger.info("Scheduler worker started (runs every minute)");
}

/**
 * Stop the scheduler worker
 */
export function stopScheduler() {
  if (schedulerTask) {
    schedulerTask.stop();
    schedulerTask = null;
    logger.info("Scheduler worker stopped");
  }
}

/**
 * Get upcoming scheduled messages
 * @param {number} limit - Maximum number of messages to return
 */
export function getUpcomingScheduled(limit = 10) {
  const db = getDb();
  const jobs = db
    .prepare(
      `
    SELECT * FROM message_queue
    WHERE status = 'scheduled'
    AND datetime(schedule_at) > datetime('now')
    ORDER BY schedule_at ASC
    LIMIT ?
  `
    )
    .all(limit);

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
          "SELECT name FROM local_contacts WHERE phone_number = ? OR phone_number LIKE ?"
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
 * Reschedule a message
 * @param {string} jobId - Job ID to reschedule
 * @param {string} newScheduleAt - New schedule time (ISO format)
 */
export function rescheduleMessage(jobId, newScheduleAt) {
  const db = getDb();

  const job = db
    .prepare("SELECT * FROM message_queue WHERE job_id = ?")
    .get(jobId);

  if (!job) {
    throw new Error("Job not found");
  }

  if (job.status === "completed") {
    throw new Error("Cannot reschedule completed job");
  }

  if (job.status === "processing") {
    throw new Error("Cannot reschedule job in progress");
  }

  db.prepare(
    `
    UPDATE message_queue
    SET schedule_at = ?, status = 'scheduled', updated_at = CURRENT_TIMESTAMP
    WHERE job_id = ?
  `
  ).run(newScheduleAt, jobId);

  logger.info(`Job ${jobId} rescheduled to ${newScheduleAt}`);

  return db.prepare("SELECT * FROM message_queue WHERE job_id = ?").get(jobId);
}

/**
 * Get scheduled messages count by date
 */
export function getScheduledCountByDate() {
  const db = getDb();
  return db
    .prepare(
      `
    SELECT
      date(schedule_at) as date,
      COUNT(*) as count
    FROM message_queue
    WHERE status = 'scheduled'
    GROUP BY date(schedule_at)
    ORDER BY date ASC
  `
    )
    .all();
}

export default {
  startScheduler,
  stopScheduler,
  getUpcomingScheduled,
  rescheduleMessage,
  getScheduledCountByDate,
};
