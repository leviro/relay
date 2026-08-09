/**
 * Raising a notification: store it, broadcast it, push it.
 *
 * One call — `notify()` — from anywhere in either process. It does the cheap,
 * certain half inline (write the row, publish to Redis so open dashboards get
 * it immediately) and lets the uncertain half (FCM, which talks to Google) run
 * behind it. It **never throws**: the caller has already done the real work —
 * sent the message, finished the campaign — and a notification failing must
 * not undo that.
 *
 * Delivery has three layers, and only the first is guaranteed:
 *   1. the feed + bell counter (always, no permission, no configuration)
 *   2. a browser popup, when the operator granted permission and a tab is open
 *   3. an FCM push, when the operator configured Firebase — the only one that
 *      reaches a closed tab
 */

import { CHANNELS } from "../events/channels.js";
import {
  NOTIFICATION_DEFAULTS,
  NOTIFICATION_SEVERITY,
  NOTIFICATION_TYPE_NAMES,
} from "../events/notificationEvents.js";
import { createLogger } from "../lib/logger.js";
import { Notification } from "../models/Notification.js";
import { getSettings } from "../models/Settings.js";

const logger = createLogger("notifications");

/** How many rows the bell keeps. Older ones are dropped as new ones arrive. */
const KEEP_ROWS = 200;

/** Prune every so often rather than on every write. */
const PRUNE_EVERY = 25;
let sinceLastPrune = 0;

/**
 * Publishing needs a Redis client, which differs per process (the worker has
 * one; the API has its own). Injected at start-up so this module imports
 * neither and can be used from both.
 *
 * @type {{publish: (channel: string, payload: string) => unknown}|null}
 */
let publisher = null;

/** @param {{publish: Function}} client */
export function setNotificationPublisher(client) {
  publisher = client;
}

/**
 * Is this type switched on? Unknown types default to on, so a newly added
 * notification is not silently invisible on an install whose settings predate
 * it.
 *
 * @param {string} type
 */
async function isEnabled(type) {
  try {
    const settings = await getSettings();
    const stored = settings.notifications?.types;
    if (!stored) return NOTIFICATION_DEFAULTS[type] !== false;
    const value = stored instanceof Map ? stored.get(type) : stored[type];
    return value === undefined
      ? NOTIFICATION_DEFAULTS[type] !== false
      : Boolean(value);
  } catch {
    // A settings read failing must not silence a notification about the very
    // outage that broke it.
    return true;
  }
}

/**
 * Raise a notification.
 *
 * @param {object} input
 * @param {string} input.type one of `NOTIFICATION_TYPES`
 * @param {string} input.title
 * @param {string} [input.body]
 * @param {string} [input.link] where clicking it should land
 * @param {object} [input.data] small, flat extras
 * @returns {Promise<object|null>} the stored row, or null if suppressed
 */
export async function notify({ type, title, body = "", link = "", data = {} }) {
  try {
    if (!NOTIFICATION_TYPE_NAMES.includes(type)) {
      logger.warn({ type }, "Unknown notification type ignored");
      return null;
    }
    if (!(await isEnabled(type))) return null;

    const row = await Notification.create({
      type,
      title,
      body,
      link,
      data,
      severity: NOTIFICATION_SEVERITY[type] || "info",
    });

    const payload = {
      id: String(row._id),
      type: row.type,
      title: row.title,
      body: row.body,
      link: row.link,
      severity: row.severity,
      data: row.data,
      createdAt: row.createdAt.toISOString(),
      readAt: null,
    };

    // Open dashboards, immediately.
    try {
      publisher?.publish(CHANNELS.NOTIFICATION_NEW, JSON.stringify(payload));
    } catch (error) {
      logger.warn({ err: error }, "Could not publish notification");
    }

    // Closed tabs, eventually — and never awaited, because Google's latency is
    // not this caller's problem.
    import("./pushFcm.js")
      .then(({ pushToBrowsers }) => pushToBrowsers(payload))
      .catch((error) => logger.error({ err: error }, "Push dispatch failed"));

    void prune();
    return payload;
  } catch (error) {
    // Deliberately swallowed. See the module comment.
    logger.error({ err: error, type }, "Could not raise notification");
    return null;
  }
}

/** Keep the feed to `KEEP_ROWS`, occasionally rather than on every write. */
async function prune() {
  sinceLastPrune += 1;
  if (sinceLastPrune < PRUNE_EVERY) return;
  sinceLastPrune = 0;
  try {
    const cutoff = await Notification.find({}, { _id: 1 })
      .sort({ createdAt: -1 })
      .skip(KEEP_ROWS)
      .limit(1)
      .lean();
    if (cutoff.length > 0) {
      await Notification.deleteMany({ _id: { $lte: cutoff[0]._id } });
    }
  } catch (error) {
    logger.warn({ err: error }, "Notification prune failed");
  }
}

/**
 * @param {{limit?: number}} [options]
 * @returns {Promise<{notifications: object[], unread: number}>}
 */
export async function listNotifications({ limit = 50 } = {}) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));
  const [rows, unread] = await Promise.all([
    Notification.find({}).sort({ createdAt: -1 }).limit(safeLimit).lean(),
    Notification.countDocuments({ readAt: null }),
  ]);
  return { notifications: rows.map(toDto), unread };
}

function toDto(row) {
  return {
    id: String(row._id),
    type: row.type,
    title: row.title ?? "",
    body: row.body ?? "",
    link: row.link ?? "",
    severity: row.severity ?? "info",
    data: row.data ?? {},
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
  };
}

/** @param {string[]} ids */
export async function markRead(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return 0;
  const result = await Notification.updateMany(
    { _id: { $in: ids }, readAt: null },
    { $set: { readAt: new Date() } },
  );
  return result.modifiedCount ?? 0;
}

export async function markAllRead() {
  const result = await Notification.updateMany(
    { readAt: null },
    { $set: { readAt: new Date() } },
  );
  return result.modifiedCount ?? 0;
}

export async function clearNotifications() {
  const result = await Notification.deleteMany({});
  return result.deletedCount ?? 0;
}

export default {
  notify,
  listNotifications,
  markRead,
  markAllRead,
  clearNotifications,
  setNotificationPublisher,
};
