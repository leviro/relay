/**
 * MessageQueue Mongoose Model
 *
 * One row per send — queued, scheduled, delivered or failed.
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
    mediaPaths: [{ type: String }],
    mediaUrl: { type: String },
    // Which gallery items this job's media was copied from, if any.
    //
    // The media itself is deleted once the message is delivered, so after a
    // send this is the only surviving handle on what was actually sent — which
    // is what lets the details dialog still show the picture.
    galleryItemIds: [{ type: String }],
    caption: { type: String },
    // Poll / buttons / list payload, already normalized by
    // lib/interactiveMessage.js. Schemaless on purpose: the three shapes have
    // nothing in common, and a discriminator per type would buy nothing when
    // the builder validates them anyway.
    interactive: { type: Schema.Types.Mixed },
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
    recurrenceAnchor: { type: Date },
    seriesId: { type: String },
    parentJobId: { type: String },
    ptt: { type: Boolean, default: false },
    source: { type: String, default: "dashboard" },
    messageKey: { type: String },
    // Set once the delivered message has been rewritten or recalled on
    // WhatsApp. `revokedAt` also gates the row: a recalled message must not
    // offer "delete for everyone" a second time.
    editedAt: { type: Date },
    revokedAt: { type: Date },
    statusDeleted: { type: Boolean, default: false },
    statusDeletedAt: { type: Date },
    processedAt: { type: Date },
    // Atomic delivery lease fields prevent concurrent-worker races and
    // crash-after-delivery replays (see src/services/deliveryLease.js).
    claimAttemptId: { type: String },
    claimLeaseUntil: { type: Date },
    deliveredAt: { type: Date },
    mirroredAt: { type: Date },
    finalizedAt: { type: Date },
  },
  { timestamps: true },
);

MessageQueueSchema.index({ status: 1 });
MessageQueueSchema.index({ scheduleAt: 1 });
// Only terminal jobs receive processedAt, so this TTL index retains active and
// scheduled jobs while automatically pruning terminal history after 30 days.
MessageQueueSchema.index(
  { processedAt: 1 },
  { expireAfterSeconds: 60 * 60 * 24 * 30 },
);

export const MessageQueue = model("MessageQueue", MessageQueueSchema);
