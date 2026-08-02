/**
 * Scheduler Worker — MongoDB edition
 * Replaces the SQLite-based scheduler with Mongoose MessageQueue model
 */

import { createLogger } from "../lib/logger.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { rescheduleJob } from "./queue.js";
import { getRecipientNameMap, recipientPhone } from "./recipientDirectory.js";

const logger = createLogger("scheduler");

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

  const recipientNames = await getRecipientNameMap(jobs.map((job) => job.jid));

  return jobs.map((job) => ({
    ...job,
    job_id: job.jobId,
    schedule_at: job.scheduleAt,
    media_path: job.mediaPath,
    recipient_name: recipientNames.get(job.jid) || null,
    recipient_phone: recipientPhone(job.jid),
  }));
}

/**
 * Reschedule a message
 */
export async function rescheduleMessage(jobId, newScheduleAt) {
  await rescheduleJob(jobId, newScheduleAt);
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
  getUpcomingScheduled,
  rescheduleMessage,
  getScheduledCountByDate,
};
