/**
 * AuditLog Mongoose Model
 * Captures every significant action in the system
 */

import mongoose from "mongoose";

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

    // Timestamps
    timestamp: { type: Date, default: Date.now },
  },
  {
    timeseries: false,
    capped: { size: 50 * 1024 * 1024, max: 100_000 }, // 50 MB cap, max 100k docs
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
    await AuditLog.create(entry);
  } catch {
    // Audit failures must never crash the app
  }
}
