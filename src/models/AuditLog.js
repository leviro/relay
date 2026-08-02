/**
 * AuditLog Mongoose Model
 * Captures every significant action in the system
 */

import mongoose from "mongoose";
import { toDate } from "../lib/dates.js";

const { Schema, model } = mongoose;

const AuditLogSchema = new Schema(
  {
    // Who
    user: { type: String, default: "system" }, // username or 'system'
    role: { type: String, default: "user" },

    // What
    action: { type: String, required: true }, // e.g. 'compose.send', 'campaign.create'
    category: {
      type: String,
      enum: [
        "auth",
        "compose",
        "campaign",
        "template",
        "contacts",
        "settings",
        "queue",
        "worker",
        "system",
      ],
      default: "system",
    },
    result: {
      type: String,
      enum: ["success", "failure", "warning"],
      default: "success",
    },

    // Request details
    method: { type: String }, // GET, POST, DELETE ...
    url: { type: String }, // full request URL
    statusCode: { type: Number }, // HTTP response code
    ip: { type: String },
    userAgent: { type: String },
    duration: { type: Number }, // ms

    // Payload (sanitized — no passwords/tokens)
    details: { type: Schema.Types.Mixed, default: {} }, // any extra metadata
    errorMsg: { type: String }, // if result=failure

    // Event time. Kept alongside the automatic createdAt/updatedAt pair because
    // it is the sort key of every audit query and is explicitly set by callers
    // that back-date an entry.
    timestamp: { type: Date, default: Date.now },
  },
  {
    timeseries: false,
    capped: { size: 50 * 1024 * 1024, max: 100_000 }, // 50 MB cap, max 100k docs
    timestamps: true,
  },
);

AuditLogSchema.index({ timestamp: -1 });
AuditLogSchema.index({ user: 1, timestamp: -1 });
AuditLogSchema.index({ category: 1, timestamp: -1 });
AuditLogSchema.index({ action: 1 });

export const AuditLog = model("AuditLog", AuditLogSchema);

/**
 * Write an audit log entry (fire-and-forget, never throws)
 */
export async function writeAudit(entry) {
  try {
    // A caller-supplied timestamp is normalized here so an unparseable value
    // can never be persisted as `Invalid Date`.
    await AuditLog.create({
      ...entry,
      timestamp: toDate(entry?.timestamp) ?? new Date(),
    });
  } catch {
    // Audit failures must never crash the app
  }
}
