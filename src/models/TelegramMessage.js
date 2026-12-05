/**
 * TelegramMessage Model
 *
 * The Telegram counterpart of MessageQueue: the durable dashboard record for a
 * Telegram send, while BullMQ remains the execution engine. Scheduling is a
 * BullMQ `delay`, exactly as on the WhatsApp side.
 */

import mongoose from "mongoose";

const { Schema, model } = mongoose;

const TelegramMessageSchema = new Schema(
  {
    jobId: { type: String, required: true, unique: true },
    chatId: { type: String, required: true },
    chatLabel: { type: String },

    // Which connected Telegram identity sends this. The bot (Bot API, token)
    // and the personal account (MTProto, phone login) reach different chats,
    // so the choice has to survive until the worker actually sends — a chat id
    // from the personal account's dialog list is meaningless to the bot.
    identity: { type: String, enum: ["bot", "personal"], default: "bot" },

    type: {
      type: String,
      enum: [
        "text",
        "image",
        "video",
        "audio",
        "document",
        "poll",
        "buttons",
        "list",
      ],
      default: "text",
    },
    // Poll / buttons / list payload in the app's canonical shape, translated to
    // Telegram's own form at send time by `lib/telegramInteractive.js`. Stored
    // canonically, not pre-translated, so the same record could be re-sent to
    // WhatsApp without losing anything.
    interactive: { type: Schema.Types.Mixed },
    // Canonical markdown (see src/lib/richText.js) — rendered to MarkdownV2 at
    // send time, so a stored message can be re-targeted at either platform.
    text: { type: String },
    caption: { type: String },
    mediaPath: { type: String },
    // See `MessageQueue.galleryItemIds` — same reason, same field.
    galleryItemIds: [{ type: String }],

    scheduleAt: { type: Date },
    status: {
      type: String,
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
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    lastError: { type: String },
    processedAt: { type: Date },
    // Atomic delivery lease fields prevent concurrent-worker races and
    // crash-after-delivery replays (see src/services/deliveryLease.js).
    claimAttemptId: { type: String },
    claimLeaseUntil: { type: Date },
    deliveredAt: { type: Date },
    mirroredAt: { type: Date },
    finalizedAt: { type: Date },

    // Telegram's id for the delivered message, for later edits or deletes.
    telegramMessageId: { type: Number },

    source: { type: String, default: "dashboard" },
    // Set when this send exists because a WhatsApp message was mirrored here.
    mirroredFromJid: { type: String },
    mirroredFromJobId: { type: String },
  },
  { timestamps: true },
);

TelegramMessageSchema.index({ status: 1, createdAt: -1 });
TelegramMessageSchema.index({ scheduleAt: 1 });
TelegramMessageSchema.index({ chatId: 1, createdAt: -1 });
// Terminal records are pruned after 30 days, matching the WhatsApp queue.
TelegramMessageSchema.index(
  { processedAt: 1 },
  { expireAfterSeconds: 60 * 60 * 24 * 30 },
);

export const TelegramMessage = model("TelegramMessage", TelegramMessageSchema);
