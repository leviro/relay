/**
 * Calendar Service
 *
 * Data access layer for calendar events
 */

import { JOB_SUMMARY_PROJECTION } from "../dto/index.js";
import { TELEGRAM_MESSAGE_PROJECTION } from "../dto/telegram.js";
import { toDate, toIso } from "../lib/dates.js";
import { createLogger } from "../lib/logger.js";
import { getOccurrencesInRange } from "../lib/recurrence.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { TelegramMessage } from "../models/TelegramMessage.js";
import { getRecipientNameMap, recipientPhone } from "./recipientDirectory.js";

const _logger = createLogger("calendar-service");
const CALENDAR_PROJECTION_MS = 366 * 24 * 60 * 60 * 1000;
// How far back the calendar renders. Without this the query loaded every
// scheduled job ever created just to draw the current month.
const CALENDAR_HISTORY_MS = 180 * 24 * 60 * 60 * 1000;

function seriesKey(job) {
  return job.seriesId || job.jobId;
}

function projectedCalendarJobs(jobs, now = new Date()) {
  const activeSeries = new Map();
  const seriesAnchors = new Map();

  for (const job of jobs) {
    if (!job.recurrence || !job.scheduleAt) continue;
    const key = seriesKey(job);
    const anchor = toDate(job.recurrenceAnchor || job.scheduleAt);
    const currentAnchor = seriesAnchors.get(key);
    if (!currentAnchor || anchor < currentAnchor)
      seriesAnchors.set(key, anchor);
    if (!["pending", "scheduled", "processing"].includes(job.status)) continue;
    const current = activeSeries.get(key);
    if (!current || toDate(job.scheduleAt) > toDate(current.scheduleAt)) {
      activeSeries.set(key, job);
    }
  }

  const end = new Date(now.getTime() + CALENDAR_PROJECTION_MS);
  const projections = [];
  for (const [key, job] of activeSeries) {
    const anchor = seriesAnchors.get(key) || toDate(job.scheduleAt);
    const occurrences = getOccurrencesInRange(job.recurrence, anchor, {
      start: new Date(
        Math.max(toDate(job.scheduleAt).getTime() + 1, now.getTime()),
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
 * Build a FullCalendar event from a job row.
 *
 * @param {object} job
 * @param {Map<string, string>} recipientNames
 * @returns {object}
 */
function toCalendarEvent(job, recipientNames) {
  const phoneOrGroup = recipientPhone(job.jid) || "Unknown";
  const isGroup = Boolean(job.jid?.includes("@g.us"));
  const contactName = recipientNames.get(job.jid) || null;
  const displayName = contactName || phoneOrGroup;

  return {
    id: job._id?.toString() || job.jobId,
    title: `${String(job.type || "text").toUpperCase()} to ${displayName}`,
    start: toIso(job.scheduleAt),
    extendedProps: {
      platform: "whatsapp",
      jobId: job.jobId,
      status: job.status,
      recurrence: job.recurrence || null,
      projected: Boolean(job.projected),
      recipient: displayName,
      recipientPhone: phoneOrGroup,
      recipientName: contactName,
      isGroup,
      messageType: job.type,
      messageText: job.text || job.caption || "",
      createdAt: toIso(job.createdAt),
    },
    className: getStatusClassName(job.status),
  };
}

/**
 * Build a FullCalendar event from a scheduled Telegram message. Telegram
 * messages have no recurrence field, so unlike `toCalendarEvent` there's no
 * projected-occurrence step for this side.
 *
 * @param {object} doc a lean TelegramMessage document
 * @returns {object}
 */
function toTelegramCalendarEvent(doc) {
  const displayName = doc.chatLabel || String(doc.chatId ?? "Unknown");

  return {
    id: doc._id?.toString() || doc.jobId,
    title: `${String(doc.type || "text").toUpperCase()} to ${displayName}`,
    start: toIso(doc.scheduleAt),
    extendedProps: {
      platform: "telegram",
      jobId: doc.jobId,
      status: doc.status,
      recurrence: null,
      projected: false,
      recipient: displayName,
      recipientPhone: null,
      recipientName: displayName,
      isGroup: doc.type !== "private",
      messageType: doc.type,
      messageText: doc.text || doc.caption || "",
      createdAt: toIso(doc.createdAt),
    },
    className: getStatusClassName(doc.status),
  };
}

/**
 * Get scheduled jobs as calendar events, bounded to the window the calendar
 * can actually display. Merges WhatsApp's MessageQueue with Telegram's
 * TelegramMessage — two collections, one calendar, tagged with `platform` in
 * `extendedProps` so the UI can filter by it.
 *
 * @param {{from?: Date, to?: Date}} [range]
 * @returns {Promise<object[]>}
 */
export async function getCalendarEvents({ from, to } = {}) {
  const now = new Date();
  const start = toDate(from) ?? new Date(now.getTime() - CALENDAR_HISTORY_MS);
  const end = toDate(to) ?? new Date(now.getTime() + CALENDAR_PROJECTION_MS);
  const scheduleRange = { scheduleAt: { $gte: start, $lte: end } };

  const [jobs, telegramMessages] = await Promise.all([
    MessageQueue.find(scheduleRange, JOB_SUMMARY_PROJECTION)
      .sort({ scheduleAt: 1 })
      .lean(),
    TelegramMessage.find(scheduleRange, TELEGRAM_MESSAGE_PROJECTION)
      .sort({ scheduleAt: 1 })
      .lean(),
  ]);

  const calendarJobs = [...jobs, ...projectedCalendarJobs(jobs, now)];
  const recipientNames = await getRecipientNameMap(
    calendarJobs.map((job) => job.jid),
  );

  return [
    ...calendarJobs.map((job) => toCalendarEvent(job, recipientNames)),
    ...telegramMessages.map(toTelegramCalendarEvent),
  ];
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
 *
 * @param {unknown} startDate
 * @param {unknown} endDate
 * @returns {Promise<object[]>}
 */
export async function getEventsByDateRange(startDate, endDate) {
  return getCalendarEvents({ from: startDate, to: endDate });
}

export default {
  getCalendarEvents,
  getEventsByDateRange,
};
