/**
 * RecipientProfile Model
 *
 * The chat photo and header metadata for one recipient, cached so the compose
 * preview can show the real thing.
 *
 * A cache rather than a live read on every keystroke for two reasons. Every
 * source is rate-limited or expensive — Baileys' `profilePictureUrl` is a
 * round trip to WhatsApp, the Bot API charges a `getChat` **and** a `getFile`
 * plus a CDN download, and MTProto has to resolve an entity — and all three
 * live in the worker process, so an uncached preview would put a durable
 * command on the queue for every character typed into the recipient box.
 *
 * `image` is a base64 data URI, the same shape `WaChannel.image` uses, and is
 * `select: false` for the same reason: it is 10–30 KB that no list response
 * should ever carry. Clients load it through /api/media/profile/… instead.
 */

import mongoose from "mongoose";
import { withUniformTimestamps } from "./timestamps.js";

const { Schema, model } = mongoose;

/**
 * How long a cached profile is served before it is refreshed in the
 * background. A photo changes rarely; presence changes constantly, which is
 * why presence carries its own timestamp and is dropped on read once stale
 * rather than being shown as though it were current.
 */
export const PROFILE_TTL_MS = 6 * 60 * 60 * 1000;
export const PRESENCE_TTL_MS = 2 * 60 * 1000;

const RecipientProfileSchema = new Schema(
  {
    // Which client fetched this. `telegram` is the bot, `telegram_user` the
    // personal MTProto account — they see different things about the same
    // chat id, so they cannot share a cache row.
    platform: {
      type: String,
      enum: ["whatsapp", "telegram", "telegram_user"],
      required: true,
    },
    // A WhatsApp JID or a Telegram chat id, verbatim.
    peerId: { type: String, required: true },

    kind: {
      type: String,
      enum: ["person", "group", "channel", "bot", "unknown"],
      default: "unknown",
    },
    name: { type: String },
    username: { type: String },
    memberCount: { type: Number },

    image: { type: String, select: false },
    // Changes when the source reports a different photo, so the client's
    // `?v=` cache-buster changes with it.
    imageId: { type: String },

    // Only ever set from a source that genuinely knows: MTProto. The Bot API
    // has no presence at all, and WhatsApp only shares it when the account's
    // privacy settings allow it.
    presence: {
      type: String,
      enum: [
        "online",
        "recently",
        "withinWeek",
        "withinMonth",
        "longAgo",
        "offline",
      ],
    },
    presenceSeenAt: { type: Date },
    presenceAt: { type: Date },

    fetchedAt: { type: Date, default: Date.now },
    // The last failure, so a chat that cannot be resolved stops being retried
    // on every render.
    lastError: { type: String },
  },
  { timestamps: true },
);

withUniformTimestamps(RecipientProfileSchema);

RecipientProfileSchema.index({ platform: 1, peerId: 1 }, { unique: true });

export const RecipientProfile = model(
  "RecipientProfile",
  RecipientProfileSchema,
);
