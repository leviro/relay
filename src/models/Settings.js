/**
 * Settings Model
 * Application-level settings stored in MongoDB
 * Single-document pattern (one settings doc per app)
 */

import mongoose from "mongoose";
import { getOrCreateSingleton } from "../lib/singletonDocument.js";

const { Schema, model } = mongoose;

const WorkingHoursSchema = new Schema(
  {
    enabled: { type: Boolean, default: false },
    startHour: { type: Number, default: 9, min: 0, max: 23 }, // 9 = 09:00
    startMinute: { type: Number, default: 0, min: 0, max: 59 },
    endHour: { type: Number, default: 21, min: 0, max: 23 }, // 21 = 21:00
    endMinute: { type: Number, default: 0, min: 0, max: 59 },
    workingDays: {
      type: [Number],
      default: [0, 1, 2, 3, 4, 5, 6], // 0=Sun ... 6=Sat — all days by default
    },
    timezone: { type: String, default: "UTC" },
  },
  { _id: false },
);

const SettingsSchema = new Schema(
  {
    // Singleton key — always 'default'
    key: { type: String, default: "default", unique: true },

    workingHours: { type: WorkingHoursSchema, default: () => ({}) },

    // Campaign defaults
    defaultDelayMinSeconds: { type: Number, default: 3 },
    defaultDelayMaxSeconds: { type: Number, default: 8 },

    // Maximum space the media gallery may occupy, in bytes. Unset falls back
    // to config.gallery.defaultMaxBytes; the gallery service clamps whatever
    // is stored here to config.gallery.hardMaxBytes.
    maxGalleryBytes: { type: Number, min: 0 },

    // Telegram notifications
    telegramBotToken: String,
    telegramChatId: String,

    // The WhatsApp connection's outbound proxy, managed entirely from the
    // Settings page. An empty `urlEncrypted` means "connect directly"; a set
    // one is used. The URL is AES-256-GCM ciphertext (src/lib/secretCrypto.js,
    // purpose "wa-proxy-url") because proxy URLs routinely carry credentials.
    // `initialized` records that the one-time copy of the .env value into this
    // document has happened, so a proxy the operator later removes is never
    // re-seeded from .env. See src/services/connectionProxy.js.
    waProxy: {
      initialized: { type: Boolean, default: false },
      urlEncrypted: { type: String, default: "" },
    },

    // Which notification types are switched on. A Map rather than fixed keys
    // so adding a type to `notificationEvents.js` needs no migration; an
    // absent key falls back to that file's default.
    notifications: {
      types: { type: Map, of: Boolean, default: () => ({}) },
    },

    // Firebase Cloud Messaging, for notifications that arrive when no tab is
    // open. Entirely optional — the feed, the bell and in-page popups work
    // without any of this. `privateKeyEncrypted` is the service account's key
    // (AES-256-GCM, purpose "fcm-private-key"); `webConfig` is the public
    // browser-side config, which is not secret and is served to the client.
    push: {
      fcm: {
        enabled: { type: Boolean, default: false },
        projectId: { type: String, default: "" },
        clientEmail: { type: String, default: "" },
        privateKeyEncrypted: { type: String, default: "", select: false },
        vapidKey: { type: String, default: "" },
        webConfig: { type: Schema.Types.Mixed, default: {} },
      },
    },
  },
  { timestamps: true },
);

export const Settings = model("Settings", SettingsSchema);

/**
 * Get (or initialize) the singleton settings document.
 *
 * @see src/lib/singletonDocument.js for why this is not `findOne`-then-`create`.
 * @returns {Promise<object>}
 */
export async function getSettings() {
  return getOrCreateSingleton(Settings);
}

/**
 * Update settings fields
 */
export async function updateSettings(fields) {
  return Settings.findOneAndUpdate(
    { key: "default" },
    { $set: fields },
    { upsert: true, returnDocument: "after", lean: true },
  );
}
