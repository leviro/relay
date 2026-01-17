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
      SELECT job_id, type, jid, text, caption, schedule_at, status, recurrence, created_at 
      FROM message_queue 
      WHERE schedule_at IS NOT NULL
    `
    )
    .all();

  return jobs.map((job) => {
    // Extract phone number from JID (remove @s.whatsapp.net or @g.us)
    const phoneOrGroup = job.jid ? job.jid.split("@")[0] : "Unknown";
    const isGroup = job.jid?.includes("@g.us");

    // Look up contact name
    let contactName = null;

    // Try WhatsApp contacts first
    if (job.jid) {
      const waContact = db
        .prepare("SELECT name FROM contacts WHERE jid = ?")
        .get(job.jid);
      if (waContact?.name) {
        contactName = waContact.name;
      }
    }

    // Try local contacts if not found
    if (!contactName && phoneOrGroup) {
      const localContact = db
        .prepare(
          "SELECT name FROM local_contacts WHERE phone_number = ? OR phone_number LIKE ?"
        )
        .get(phoneOrGroup, `%${phoneOrGroup}`);
      if (localContact?.name) {
        contactName = localContact.name;
      }
    }

    // Display name: prefer contact name, fallback to phone/group ID
    const displayName = contactName || phoneOrGroup;

    return {
      id: job.job_id,
      title: `${job.type.toUpperCase()} to ${displayName}`,
      start: job.schedule_at,
      extendedProps: {
        jobId: job.job_id,
        status: job.status,
        recurrence: job.recurrence,
        recipient: displayName,
        recipientPhone: phoneOrGroup,
        recipientName: contactName,
        isGroup,
        messageType: job.type,
        messageText: job.text || job.caption || "",
        createdAt: job.created_at,
      },
      className: getStatusClassName(job.status),
    };
  });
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
