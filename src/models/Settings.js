/**
 * Settings Model
 * Application-level settings stored in MongoDB
 * Single-document pattern (one settings doc per app)
 */

import mongoose from "mongoose";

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

    // The WhatsApp connection's outbound proxy. `mode` picks between the
    // .env default ("env"), an explicit direct connection ("direct") and an
    // operator-supplied URL ("custom"). The URL itself is AES-256-GCM
    // ciphertext (src/lib/secretCrypto.js, purpose "wa-proxy-url") because
    // proxy URLs routinely carry credentials; it is kept when the mode
    // switches away so switching back does not mean re-typing it.
    waProxy: {
      mode: {
        type: String,
        enum: ["env", "direct", "custom"],
        default: "env",
      },
      urlEncrypted: { type: String, default: "" },
    },
  },
  { timestamps: true },
);

export const Settings = model("Settings", SettingsSchema);

/**
 * Get (or initialize) the singleton settings document
 */
export async function getSettings() {
  let settings = await Settings.findOne({ key: "default" }).lean();
  if (!settings) {
    settings = await Settings.create({ key: "default" });
    settings = settings.toObject();
  }
  return settings;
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
