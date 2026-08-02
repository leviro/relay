/**
 * Scheduler Worker — MongoDB edition
 * Replaces the SQLite-based scheduler with Mongoose MessageQueue model
 */

import { createLogger } from "../lib/logger.js";
import { getOccurrencesInRange } from "../lib/recurrence.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { rescheduleJob } from "./queue.js";
import { getRecipientNameMap, recipientPhone } from "./recipientDirectory.js";

const logger = createLogger("scheduler");
const PROJECTION_HORIZON_MS = 366 * 24 * 60 * 60 * 1000;

function projectedJob(job, scheduleAt) {
  const seriesId = job.seriesId || job.jobId;
  const projectionId = `${seriesId}:occurrence:${scheduleAt.toISOString()}`;
  return {
    ...job,
    _id: null,
    jobId: projectionId,
    job_id: projectionId,
    parentJobId: job.jobId,
    parent_job_id: job.jobId,
    scheduleAt,
    schedule_at: scheduleAt,
    status: "scheduled",
    projected: true,
  };
}

function expandUpcomingJobs(jobs, limit, now = new Date()) {
  const horizon = new Date(now.getTime() + PROJECTION_HORIZON_MS);
  const expanded = [...jobs];

  for (const job of jobs) {
    if (!job.recurrence || !job.scheduleAt) continue;
    const anchor = job.recurrenceAnchor || job.scheduleAt;
    const occurrences = getOccurrencesInRange(job.recurrence, anchor, {
      start: new Date(new Date(job.scheduleAt).getTime() + 1),
      end: horizon,
      limit,
      includeAnchor: false,
    });
    expanded.push(...occurrences.map((date) => projectedJob(job, date)));
  }

  return expanded
    .sort((a, b) => new Date(a.scheduleAt) - new Date(b.scheduleAt))
    .slice(0, limit);
}

/**
 * Get upcoming scheduled messages (with recipient name enrichment)
 */
export async function getUpcomingScheduled(limit = 10) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 10, 1000));
  const jobs = await MessageQueue.find({
    status: "scheduled",
    scheduleAt: { $gt: new Date() },
  })
    .sort({ scheduleAt: 1 })
    .limit(safeLimit)
    .lean();

  const recipientNames = await getRecipientNameMap(jobs.map((job) => job.jid));

  const enrichedJobs = jobs.map((job) => ({
    ...job,
    job_id: job.jobId,
    schedule_at: job.scheduleAt,
    media_path: job.mediaPath,
    recipient_name: recipientNames.get(job.jid) || null,
    recipient_phone: recipientPhone(job.jid),
  }));

  return expandUpcomingJobs(enrichedJobs, safeLimit);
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
  const jobs = await getUpcomingScheduled(1000);
  const counts = new Map();
  for (const job of jobs) {
    const date = new Date(job.schedule_at).toISOString().slice(0, 10);
    counts.set(date, (counts.get(date) || 0) + 1);
  }
  return [...counts.entries()].map(([date, count]) => ({ date, count }));
}

export default {
  getUpcomingScheduled,
  rescheduleMessage,
  getScheduledCountByDate,
};
