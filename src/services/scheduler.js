/**
 * Scheduler Worker — MongoDB edition
 * Replaces the SQLite-based scheduler with Mongoose MessageQueue model
 */

import cron from "node-cron";
import { createLogger } from "../lib/logger.js";
import { Contact } from "../models/Contact.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { getContacts } from "./whatsapp.js";

const logger = createLogger("scheduler");

let schedulerTask = null;

/**
 * Move all due 'scheduled' messages to 'pending' so the queue processor picks them up
 */
async function processScheduledMessages() {
  try {
    const result = await MessageQueue.updateMany(
      { status: "scheduled", scheduleAt: { $lte: new Date() } },
      { status: "pending" },
    );
    if (result.modifiedCount > 0) {
      logger.info(
        `Moved ${result.modifiedCount} scheduled messages to pending`,
      );
    }
  } catch (error) {
    logger.error({ err: error }, "Error processing scheduled messages");
  }
}

export function startScheduler() {
  if (schedulerTask) {
    logger.warn("Scheduler already running");
    return;
  }
  logger.info("Starting scheduler worker...");
  schedulerTask = cron.schedule("* * * * *", processScheduledMessages, {
    scheduled: true,
    timezone: "UTC",
  });
  processScheduledMessages();
  logger.info("Scheduler worker started (runs every minute)");
}

export function stopScheduler() {
  if (schedulerTask) {
    schedulerTask.stop();
    schedulerTask = null;
    logger.info("Scheduler worker stopped");
  }
}

/**
 * Get upcoming scheduled messages (with recipient name enrichment)
 */
export async function getUpcomingScheduled(limit = 10) {
  const jobs = await MessageQueue.find({
    status: "scheduled",
    scheduleAt: { $gt: new Date() },
  })
    .sort({ scheduleAt: 1 })
    .limit(limit)
    .lean();

  const waContacts = await getContacts();

  return Promise.all(
    jobs.map(async (job) => {
      const phoneNumber = job.jid?.split("@")[0];
      let contactName = null;
      const waC = waContacts.find((c) => c.jid === job.jid);
      if (waC?.name) {
        contactName = waC.name;
      }
      if (!contactName && phoneNumber) {
        const local = await Contact.findOne({
          $or: [
            { phoneNumber },
            { phoneNumber: { $regex: `${phoneNumber}$` } },
          ],
        }).lean();
        if (local?.name) contactName = local.name;
      }
      return {
        ...job,
        job_id: job.jobId,
        schedule_at: job.scheduleAt,
        media_path: job.mediaPath,
        recipient_name: contactName,
        recipient_phone: phoneNumber,
      };
    }),
  );
}

/**
 * Reschedule a message
 */
export async function rescheduleMessage(jobId, newScheduleAt) {
  const job = await MessageQueue.findOne({ jobId }).lean();
  if (!job) throw new Error("Job not found");
  if (job.status === "completed")
    throw new Error("Cannot reschedule completed job");
  if (job.status === "processing")
    throw new Error("Cannot reschedule job in progress");
  await MessageQueue.updateOne(
    { jobId },
    { scheduleAt: new Date(newScheduleAt), status: "scheduled" },
  );
  logger.info(`Job ${jobId} rescheduled to ${newScheduleAt}`);
  return MessageQueue.findOne({ jobId }).lean();
}

/**
 * Get scheduled message count grouped by date
 */
export async function getScheduledCountByDate() {
  return MessageQueue.aggregate([
    { $match: { status: "scheduled" } },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$scheduleAt" } },
        count: { $sum: 1 },
      },
    },
    { $project: { date: "$_id", count: 1, _id: 0 } },
    { $sort: { date: 1 } },
  ]);
}

export default {
  startScheduler,
  stopScheduler,
  getUpcomingScheduled,
  rescheduleMessage,
  getScheduledCountByDate,
};
