/**
 * Scheduler queries.
 *
 * Scheduling itself is BullMQ's `delay`; this module only reads and reschedules
 * the MessageQueue rows the dashboard renders.
 */

import {
  CAMPAIGN_JOB_PROJECTION,
  JOB_SUMMARY_PROJECTION,
  toCampaignJobDtoList,
  toJobDto,
  toJobDtoList,
} from "../dto/index.js";
import { toDate, toIsoDay } from "../lib/dates.js";
import { createLogger } from "../lib/logger.js";
import { getOccurrencesInRange } from "../lib/recurrence.js";
import { Campaign } from "../models/Campaign.js";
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
 * The occurrence after this one, so a recurring row can say what "weekly"
 * actually means without listing a year of them.
 *
 * @param {object} job
 * @returns {Date|null}
 */
function followingOccurrence(job) {
  if (!job?.recurrence || !job?.scheduleAt) return null;
  const anchor = job.recurrenceAnchor || job.scheduleAt;
  const [next] = getOccurrencesInRange(job.recurrence, anchor, {
    start: new Date(toDate(job.scheduleAt).getTime() + 1),
    end: new Date(Date.now() + PROJECTION_HORIZON_MS),
    limit: 1,
    includeAnchor: false,
  });
  return next ?? null;
}

/**
 * Get upcoming scheduled messages (with recipient name enrichment).
 *
 * **Recurring jobs are one row by default.** A weekly reminder has exactly one
 * pending job — the next send — and projecting the rest produced fifty rows
 * saying the same thing, which buried every other schedule under one. The row
 * carries its recurrence and the occurrence after it instead, which is the
 * information those fifty rows were standing in for.
 *
 * `expandRecurring` is for the calendar, where a dot on every Friday is the
 * whole point.
 *
 * @param {number} [limit]
 * @param {{expandRecurring?: boolean}} [options]
 * @returns {Promise<object[]>}
 */
export async function getUpcomingScheduled(limit = 10, options = {}) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 10, 1000));
  const jobs = await MessageQueue.find(
    { status: "scheduled", scheduleAt: { $gt: new Date() } },
    JOB_SUMMARY_PROJECTION,
  )
    .sort({ scheduleAt: 1 })
    .limit(safeLimit)
    .lean();

  // Expanded before name resolution so each projected occurrence carries the
  // same recipient name as its parent.
  const rows = options.expandRecurring
    ? expandUpcomingJobs(jobs, safeLimit)
    : jobs.map((job) => ({
        ...job,
        nextOccurrenceAt: followingOccurrence(job),
      }));

  const recipientNames = await getRecipientNameMap(rows.map((job) => job.jid));
  const messages = toJobDtoList(rows, recipientNames, recipientPhone);

  // A campaign with a future start time is an upcoming send too, and it never
  // had a MessageQueue row to be found by the query above — which is why a
  // scheduled campaign showed up on neither this list nor the dashboard.
  const campaigns = await Campaign.find(
    {
      status: { $in: ["draft", "queued", "paused"] },
      scheduledStartTime: { $gt: new Date() },
    },
    CAMPAIGN_JOB_PROJECTION,
  )
    .sort({ scheduledStartTime: 1 })
    .limit(safeLimit)
    .lean();

  return [...messages, ...toCampaignJobDtoList(campaigns)]
    .sort((a, b) => new Date(a.schedule_at) - new Date(b.schedule_at))
    .slice(0, safeLimit);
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
  // Expanded on purpose: a heat map that skipped the repeats would show a
  // weekly reminder as a single day.
  const jobs = await getUpcomingScheduled(1000, { expandRecurring: true });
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
