/**
 * Calendar Service
 *
 * Data access layer for calendar events
 */

import { createLogger } from "../lib/logger.js";
import { getOccurrencesInRange } from "../lib/recurrence.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { getRecipientNameMap, recipientPhone } from "./recipientDirectory.js";

const _logger = createLogger("calendar-service");
const CALENDAR_PROJECTION_MS = 366 * 24 * 60 * 60 * 1000;

function seriesKey(job) {
  return job.seriesId || job.jobId;
}

function projectedCalendarJobs(jobs, now = new Date()) {
  const activeSeries = new Map();
  const seriesAnchors = new Map();

  for (const job of jobs) {
    if (!job.recurrence || !job.scheduleAt) continue;
    const key = seriesKey(job);
    const anchor = new Date(job.recurrenceAnchor || job.scheduleAt);
    const currentAnchor = seriesAnchors.get(key);
    if (!currentAnchor || anchor < currentAnchor)
      seriesAnchors.set(key, anchor);
    if (!["pending", "scheduled", "processing"].includes(job.status)) continue;
    const current = activeSeries.get(key);
    if (!current || new Date(job.scheduleAt) > new Date(current.scheduleAt)) {
      activeSeries.set(key, job);
    }
  }

  const end = new Date(now.getTime() + CALENDAR_PROJECTION_MS);
  const projections = [];
  for (const [key, job] of activeSeries) {
    const anchor = seriesAnchors.get(key) || new Date(job.scheduleAt);
    const occurrences = getOccurrencesInRange(job.recurrence, anchor, {
      start: new Date(
        Math.max(new Date(job.scheduleAt).getTime() + 1, now.getTime()),
      ),
      end,
      includeAnchor: false,
    });
    for (const scheduleAt of occurrences) {
      projections.push({
        ...job,
        _id: null,
        jobId: `${key}:occurrence:${scheduleAt.toISOString()}`,
        scheduleAt,
        status: "scheduled",
        projected: true,
      });
    }
  }
  return projections;
}

/**
 * Get all scheduled jobs as calendar events
 */
export async function getCalendarEvents() {
  const jobs = await MessageQueue.find({ scheduleAt: { $ne: null } }).lean();
  const calendarJobs = [...jobs, ...projectedCalendarJobs(jobs)];
  const recipientNames = await getRecipientNameMap(
    calendarJobs.map((job) => job.jid),
  );

  const results = calendarJobs.map((job) => {
    // Extract phone number from JID (remove @s.whatsapp.net or @g.us)
    const phoneOrGroup = recipientPhone(job.jid) || "Unknown";
    const isGroup = job.jid?.includes("@g.us");
    const contactName = recipientNames.get(job.jid) || null;

    // Display name: prefer contact name, fallback to phone/group ID
    const displayName = contactName || phoneOrGroup;

    return {
      id: job._id?.toString() || job.jobId,
      title: `${job.type.toUpperCase()} to ${displayName}`,
      start: job.scheduleAt,
      extendedProps: {
        jobId: job.jobId,
        status: job.status,
        recurrence: job.recurrence,
        projected: Boolean(job.projected),
        recipient: displayName,
        recipientPhone: phoneOrGroup,
        recipientName: contactName,
        isGroup,
        messageType: job.type,
        messageText: job.text || job.caption || "",
        createdAt: job.createdAt,
      },
      className: getStatusClassName(job.status),
    };
  });

  return results;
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
export async function getEventsByDateRange(startDate, endDate) {
  const jobs = await MessageQueue.find({
    scheduleAt: {
      $ne: null,
      $gte: startDate,
      $lte: endDate,
    },
  }).lean();

  return jobs.map((job) => ({
    id: job._id.toString(),
    title: `${job.type.toUpperCase()} to ${job.jid}`,
    start: job.scheduleAt,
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
