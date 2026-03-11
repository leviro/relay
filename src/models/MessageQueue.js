/**
 * MessageQueue Mongoose Model
 * Replaces the SQLite message_queue table
 */
import mongoose from "mongoose";

const { Schema, model } = mongoose;

const MessageQueueSchema = new Schema(
  {
    jobId: { type: String, required: true, unique: true },
    jid: { type: String, required: true },
    type: { type: String, required: true, default: "text" },
    text: { type: String },
    mediaPath: { type: String },
    mediaUrl: { type: String },
    caption: { type: String },
    scheduleAt: { type: Date },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    status: {
      type: String,
      required: true,
      default: "pending",
      enum: [
        "pending",
        "scheduled",
        "processing",
        "completed",
        "failed",
        "cancelled",
      ],
    },
    lastError: { type: String },
    recurrence: { type: String },
    ptt: { type: Boolean, default: false },
    source: { type: String, default: "dashboard" },
    messageKey: { type: String },
    statusDeleted: { type: Boolean, default: false },
    statusDeletedAt: { type: Date },
    processedAt: { type: Date },
  },
  { timestamps: true },
);

MessageQueueSchema.index({ status: 1 });
MessageQueueSchema.index({ scheduleAt: 1 });
MessageQueueSchema.index({ jobId: 1 });
MessageQueueSchema.index({ statusDeleted: 1 });

export const MessageQueue = model("MessageQueue", MessageQueueSchema);
