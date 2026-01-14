/**
 * Calendar Service
 *
 * Data access layer for calendar events
 */

import { getDb } from "../database/index.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("calendar-service");

/**
 * Get all scheduled jobs as calendar events
 */
export function getCalendarEvents() {
  const db = getDb();
  const jobs = db
    .prepare(
      `
      SELECT job_id, type, jid, schedule_at, status, recurrence 
      FROM message_queue 
      WHERE schedule_at IS NOT NULL
    `
    )
    .all();

  return jobs.map((job) => ({
    id: job.job_id,
    title: `${job.type.toUpperCase()} to ${job.jid}`,
    start: job.schedule_at,
    extendedProps: {
      status: job.status,
      recurrence: job.recurrence,
    },
    className: getStatusClassName(job.status),
  }));
}

/**
 * Get CSS class for status color coding
 */
function getStatusClassName(status) {
  switch (status) {
    case "completed":
      return "bg-success";
    case "failed":
      return "bg-error";
    case "cancelled":
      return "bg-neutral";
    default:
      return "bg-primary";
  }
}

/**
 * Get events for a specific date range
 */
export function getEventsByDateRange(startDate, endDate) {
  const db = getDb();
  const jobs = db
    .prepare(
      `
      SELECT job_id, type, jid, schedule_at, status, recurrence 
      FROM message_queue 
      WHERE schedule_at IS NOT NULL 
      AND schedule_at >= ? 
      AND schedule_at <= ?
    `
    )
    .all(startDate, endDate);

  return jobs.map((job) => ({
    id: job.job_id,
    title: `${job.type.toUpperCase()} to ${job.jid}`,
    start: job.schedule_at,
    extendedProps: {
      status: job.status,
      recurrence: job.recurrence,
    },
    className: getStatusClassName(job.status),
  }));
}

export default {
  getCalendarEvents,
  getEventsByDateRange,
};
