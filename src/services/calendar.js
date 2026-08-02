/**
 * Calendar Service
 *
 * Data access layer for calendar events
 */

import { createLogger } from "../lib/logger.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { getRecipientNameMap, recipientPhone } from "./recipientDirectory.js";

const _logger = createLogger("calendar-service");

/**
 * Get all scheduled jobs as calendar events
 */
export async function getCalendarEvents() {
  const jobs = await MessageQueue.find({ scheduleAt: { $ne: null } }).lean();
  const recipientNames = await getRecipientNameMap(jobs.map((job) => job.jid));

  const results = jobs.map((job) => {
    // Extract phone number from JID (remove @s.whatsapp.net or @g.us)
    const phoneOrGroup = recipientPhone(job.jid) || "Unknown";
    const isGroup = job.jid?.includes("@g.us");
    const contactName = recipientNames.get(job.jid) || null;

    // Display name: prefer contact name, fallback to phone/group ID
    const displayName = contactName || phoneOrGroup;

    return {
      id: job._id.toString(),
      title: `${job.type.toUpperCase()} to ${displayName}`,
      start: job.scheduleAt,
      extendedProps: {
        jobId: job._id.toString(),
        status: job.status,
        recurrence: job.recurrence,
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
