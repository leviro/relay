/**
 * When a sent message can still be changed, and how.
 *
 * Pure and dependency-free on purpose. The DTO layer needs this verdict so the
 * UI offers exactly the actions the server would accept, and the DTO layer must
 * not reach into a service that opens BullMQ queues at import time.
 */

import { hoursBetween } from "./dates.js";

/**
 * WhatsApp accepts an edit for roughly fifteen minutes. Past it the server
 * takes the message and drops the edit silently — no error reaches us — so the
 * window has to be enforced here or the operator gets a success toast for
 * something that never happened.
 */
export const EDIT_WINDOW_MINUTES = 15;

/**
 * "Delete for everyone" is allowed for about two days. Same failure mode as
 * above: past the window the recipient simply keeps the message.
 */
export const REVOKE_WINDOW_HOURS = 48;

/** Statuses whose content can still be rewritten before it is sent. */
export const EDITABLE_QUEUED = ["pending", "scheduled"];

/** Message types whose body is text the operator can retype. */
const EDITABLE_TYPES = ["text", "image", "video", "document", "album"];

/**
 * @param {Date|string|null|undefined} date
 * @returns {number} minutes elapsed, or Infinity when the date is unusable
 */
export function minutesSince(date) {
  const hours = hoursBetween(date, new Date());
  return hours === null ? Number.POSITIVE_INFINITY : hours * 60;
}

/**
 * Which revision actions a job or campaign recipient currently supports.
 *
 * @param {{status?: string, type?: string, jid?: string, messageKey?: unknown,
 *   statusDeleted?: boolean, revokedAt?: Date|string|null,
 *   createdAt?: Date|string, sentAt?: Date|string}} job
 * @returns {{canEdit: boolean, canRevoke: boolean, queued: boolean}}
 */
export function revisionCapabilities(job) {
  if (!job) return { canEdit: false, canRevoke: false, queued: false };

  if (EDITABLE_QUEUED.includes(job.status)) {
    // Nothing has left the building yet, so both windows are irrelevant and a
    // recall is just a cancellation — offered elsewhere on the row.
    return {
      queued: true,
      canEdit: EDITABLE_TYPES.includes(job.type || "text"),
      canRevoke: false,
    };
  }

  if (job.status !== "sent" && job.status !== "completed") {
    return { canEdit: false, canRevoke: false, queued: false };
  }
  if (!job.messageKey || job.statusDeleted || job.revokedAt) {
    return { canEdit: false, canRevoke: false, queued: false };
  }

  const age = minutesSince(job.sentAt || job.createdAt);
  // A status update can be recalled — WhatsApp calls it "delete" and it has its
  // own 24-hour window on the status endpoint — but never edited.
  const isStatus = job.jid === "status@broadcast";

  return {
    queued: false,
    canEdit: !isStatus && age <= EDIT_WINDOW_MINUTES,
    canRevoke: !isStatus && age <= REVOKE_WINDOW_HOURS * 60,
  };
}

/**
 * Parse a stored key. Returns null rather than throwing: a record written by an
 * older build can hold something unparseable, and that should read as "no key"
 * rather than crash the endpoint.
 *
 * @param {string|object|null|undefined} stored
 * @returns {object|null}
 */
export function parseMessageKey(stored) {
  if (!stored) return null;
  if (typeof stored === "object") return stored.id ? stored : null;
  try {
    const parsed = JSON.parse(stored);
    return parsed?.id ? parsed : null;
  } catch {
    return null;
  }
}
