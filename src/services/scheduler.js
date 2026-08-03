/**
 * Scheduler Worker — MongoDB edition
 * Replaces the SQLite-based scheduler with Mongoose MessageQueue model
 */

import {
  JOB_SUMMARY_PROJECTION,
  toJobDto,
  toJobDtoList,
} from "../dto/index.js";
import { toDate, toIsoDay } from "../lib/dates.js";
import { createLogger } from "../lib/logger.js";
import { getOccurrencesInRange } from "../lib/recurrence.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { rescheduleJob } from "./queue.js";
import { getRecipientNameMap, recipientPhone } from "./recipientDirectory.js";

const logger = createLogger("scheduler");
const PROJECTION_HORIZON_MS = 366 * 24 * 60 * 60 * 1000;

/**
 * A future occurrence of a recurring job that has no MongoDB row yet — the
 * calendar and "upcoming" lists render these so a weekly reminder doesn't look
 * like a one-off.
 *
 * @param {object} job a lean MessageQueue document
 * @param {Date} scheduleAt
 * @returns {object}
 */
function projectedJob(job, scheduleAt) {
  const seriesId = job.seriesId || job.jobId;
  const projectionId = `${seriesId}:occurrence:${scheduleAt.toISOString()}`;
  return {
    ...job,
    _id: null,
    jobId: projectionId,
    parentJobId: job.jobId,
    scheduleAt,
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
      start: new Date(toDate(job.scheduleAt).getTime() + 1),
      end: horizon,
      limit,
      includeAnchor: false,
    });
    expanded.push(...occurrences.map((date) => projectedJob(job, date)));
  }

  return expanded
    .sort((a, b) => toDate(a.scheduleAt) - toDate(b.scheduleAt))
    .slice(0, limit);
}

/**
 * Get upcoming scheduled messages (with recipient name enrichment)
 *
 * @param {number} [limit]
 * @returns {Promise<object[]>}
 */
export async function getUpcomingScheduled(limit = 10) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 10, 1000));
  const jobs = await MessageQueue.find(
    { status: "scheduled", scheduleAt: { $gt: new Date() } },
    JOB_SUMMARY_PROJECTION,
  )
    .sort({ scheduleAt: 1 })
    .limit(safeLimit)
    .lean();

  // Recurring rows are expanded before name resolution so each projected
  // occurrence carries the same recipient name as its parent.
  const expanded = expandUpcomingJobs(jobs, safeLimit);
  const recipientNames = await getRecipientNameMap(
    expanded.map((job) => job.jid),
  );
  return toJobDtoList(expanded, recipientNames, recipientPhone);
}

/**
 * Reschedule a message
 *
 * @param {string} jobId
 * @param {unknown} newScheduleAt
 * @returns {Promise<object|null>}
 */
export async function rescheduleMessage(jobId, newScheduleAt) {
  await rescheduleJob(jobId, newScheduleAt);
  logger.info(`Job ${jobId} rescheduled to ${newScheduleAt}`);
  const doc = await MessageQueue.findOne(
    { jobId },
    JOB_SUMMARY_PROJECTION,
  ).lean();
  return toJobDto(doc);
}

/**
 * Scheduled message counts grouped by UTC day, for the calendar heat map.
 *
 * @returns {Promise<{date: string, count: number}[]>}
 */
export async function getScheduledCountByDate() {
  const jobs = await getUpcomingScheduled(1000);
  const counts = new Map();
  for (const job of jobs) {
    const date = toIsoDay(job.scheduleAt);
    if (!date) continue;
    counts.set(date, (counts.get(date) || 0) + 1);
  }
  return [...counts.entries()].map(([date, count]) => ({ date, count }));
}

export default {
  getUpcomingScheduled,
  rescheduleMessage,
  getScheduledCountByDate,
};
