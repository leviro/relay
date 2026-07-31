/**
 * Calendar Service
 *
 * Data access layer for calendar events
 */

import { createLogger } from "../lib/logger.js";
import { Contact } from "../models/Contact.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { WaContact } from "../models/WaContact.js";

const _logger = createLogger("calendar-service");

/**
 * Get all scheduled jobs as calendar events
 */
export async function getCalendarEvents() {
  const jobs = await MessageQueue.find({ scheduleAt: { $ne: null } }).lean();

  const results = await Promise.all(
    jobs.map(async (job) => {
      // Extract phone number from JID (remove @s.whatsapp.net or @g.us)
      const phoneOrGroup = job.jid ? job.jid.split("@")[0] : "Unknown";
      const isGroup = job.jid?.includes("@g.us");

      // Look up contact name
      let contactName = null;

      // Try WhatsApp contacts first
      if (job.jid) {
        const waContact = await WaContact.findOne({ jid: job.jid }).lean();
        if (waContact?.name) {
          contactName = waContact.name;
        }
      }

      // Try local contacts if not found
      if (!contactName && phoneOrGroup) {
        const localContact = await Contact.findOne({
          $or: [
            { phoneNumber: phoneOrGroup },
            { phoneNumber: { $regex: `${phoneOrGroup}$` } },
          ],
        }).lean();
        if (localContact?.name) {
          contactName = localContact.name;
        }
      }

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
    }),
  );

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
