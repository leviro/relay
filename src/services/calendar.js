/**
 * Calendar Service
 *
 * Data access layer for calendar events
 */

import { JOB_SUMMARY_PROJECTION } from "../dto/index.js";
import { TELEGRAM_MESSAGE_PROJECTION } from "../dto/telegram.js";
import { telegramChatKind, waChatKind } from "../lib/chatKind.js";
import { toDate, toIso } from "../lib/dates.js";
import { createLogger } from "../lib/logger.js";
import { getOccurrencesInRange } from "../lib/recurrence.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { TelegramChat } from "../models/TelegramChat.js";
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
        // The row this occurrence was computed *from*. The synthetic id above
        // exists so FullCalendar can tell two dots apart and addresses nothing
        // — a card offering "cancel" against it would fail with "job not
        // found", and the operator's actual intent (cancel the series) is
        // served by the one real job the series has.
        sourceJobId: job.jobId,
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
 * `recipient` is a **name or nothing** — never the JID's local part. Only a
 * personal chat is addressed by a phone number; a group, channel or newsletter
 * id is eighteen digits that told the operator nothing when they appeared as
 * the recipient of every scheduled send. The client renders the `chatKind`
 * label instead, and the id keeps its labelled row in the details dialog.
 *
 * The title is left to the client for the same reason it renders the fallback:
 * both are user-facing copy, and the catalogue is over there.
 *
 * @param {object} job
 * @param {Map<string, string>} recipientNames
 * @returns {object}
 */
function toCalendarEvent(job, recipientNames) {
  const kind = waChatKind(job.jid);
  const phone = kind === "person" ? recipientPhone(job.jid) : null;
  const contactName = recipientNames.get(job.jid) || null;
  const displayName = contactName || phone || null;

  return {
    id: job._id?.toString() || job.jobId,
    title: displayName || "",
    start: toIso(job.scheduleAt),
    extendedProps: {
      platform: "whatsapp",
      jobId: job.jobId,
      // Equal to `jobId` for a real row; for a projected occurrence it is the
      // series' own job, which is the thing any action addresses.
      sourceJobId: job.sourceJobId || job.jobId,
      status: job.status,
      recurrence: job.recurrence || null,
      projected: Boolean(job.projected),
      recipient: displayName,
      recipientPhone: phone,
      recipientName: contactName,
      chatKind: kind,
      isGroup: kind === "group" || kind === "channel",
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
 * `doc.type` is the **message** type (text/image/poll…), not the chat's — the
 * kind of chat lives on `TelegramChat`, which is why it is passed in. Reading
 * the message type as a chat type is what made every Telegram event render
 * with the group icon.
 *
 * @param {object} doc a lean TelegramMessage document
 * @param {Map<string, string>} chatKinds chatId → `src/lib/chatKind.js` kind
 * @returns {object}
 */
function toTelegramCalendarEvent(doc, chatKinds) {
  // A numeric chat id is as unreadable as a newsletter JID, so it is not a
  // fallback here either.
  const displayName = doc.chatLabel || null;
  const kind = chatKinds.get(String(doc.chatId ?? "")) || "unknown";

  return {
    id: doc._id?.toString() || doc.jobId,
    title: displayName || "",
    start: toIso(doc.scheduleAt),
    extendedProps: {
      platform: "telegram",
      jobId: doc.jobId,
      // Telegram has no recurrence, so nothing here is ever projected and the
      // two ids are always the same one. Sent anyway, so the client needs no
      // per-platform branch to find the job an action addresses.
      sourceJobId: doc.jobId,
      status: doc.status,
      recurrence: null,
      projected: false,
      recipient: displayName,
      recipientPhone: null,
      recipientName: displayName,
      chatKind: kind,
      isGroup: kind === "group" || kind === "channel",
      messageType: doc.type,
      messageText: doc.text || doc.caption || "",
      createdAt: toIso(doc.createdAt),
    },
    className: getStatusClassName(doc.status),
  };
}

/**
 * @param {object[]} messages lean TelegramMessage documents
 * @returns {Promise<Map<string, string>>}
 */
async function telegramChatKinds(messages) {
  const chatIds = [
    ...new Set(messages.map((doc) => String(doc.chatId ?? "")).filter(Boolean)),
  ];
  if (!chatIds.length) return new Map();

  const chats = await TelegramChat.find({ chatId: { $in: chatIds } })
    .select("chatId type")
    .lean();

  return new Map(
    chats.map((chat) => [String(chat.chatId), telegramChatKind(chat.type)]),
  );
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
  const [recipientNames, chatKinds] = await Promise.all([
    getRecipientNameMap(calendarJobs.map((job) => job.jid)),
    telegramChatKinds(telegramMessages),
  ]);

  return [
    ...calendarJobs.map((job) => toCalendarEvent(job, recipientNames)),
    ...telegramMessages.map((doc) => toTelegramCalendarEvent(doc, chatKinds)),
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
