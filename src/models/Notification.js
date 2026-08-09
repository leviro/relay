/**
 * The notification feed behind the bell icon.
 *
 * Persisted rather than kept in memory for two reasons: the unread count has
 * to survive a page reload (and a server restart), and a notification raised
 * while nobody had the dashboard open is exactly the one worth keeping. The
 * collection is trimmed by `pruneNotifications` rather than a TTL index,
 * because "the last 200" is what a bell menu needs — an age-based rule would
 * either empty a quiet install or keep thousands from a busy one.
 */

import mongoose from "mongoose";
import { NOTIFICATION_TYPE_NAMES } from "../events/notificationEvents.js";

const { Schema, model } = mongoose;

const NotificationSchema = new Schema(
  {
    type: { type: String, required: true, enum: NOTIFICATION_TYPE_NAMES },
    // Pre-rendered on the server: the same text goes to the bell, the browser
    // popup and the push message, and the worker has the context to write it.
    title: { type: String, required: true },
    body: { type: String, default: "" },
    severity: {
      type: String,
      enum: ["info", "success", "warning", "error"],
      default: "info",
    },
    // Where clicking it should land, e.g. "/session" or "/campaign".
    link: { type: String, default: "" },
    // Small, flat extras for the details view — never a Mongoose document.
    data: { type: Schema.Types.Mixed, default: {} },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// The bell reads "newest first" and counts unread; both are served by these.
NotificationSchema.index({ createdAt: -1 });
NotificationSchema.index({ readAt: 1, createdAt: -1 });

export const Notification = model("Notification", NotificationSchema);

export default Notification;
