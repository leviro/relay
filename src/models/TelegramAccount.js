/**
 * TelegramAccount Model
 *
 * The bot this app sends through. Single-document pattern, like Settings.
 *
 * The token is a credential: it is stored here so the worker can read it
 * without an env-var restart, but it is never projected into a DTO and never
 * returned by any endpoint — the UI only ever sees the bot's identity and a
 * masked hint.
 */

import mongoose from "mongoose";
import { getOrCreateSingleton } from "../lib/singletonDocument.js";

const { Schema, model } = mongoose;

const TelegramAccountSchema = new Schema(
  {
    key: { type: String, default: "default", unique: true },

    botToken: { type: String },
    // First and last few characters, for "is this the token I think it is?"
    // without ever sending the token itself.
    tokenHint: { type: String },

    botId: { type: Number },
    botUsername: { type: String },
    botName: { type: String },

    isActive: { type: Boolean, default: false },
    lastVerifiedAt: { type: Date },
    lastSyncAt: { type: Date },
    // Telegram's getUpdates offset. Persisted so chat discovery resumes where
    // it left off instead of re-reading (or losing) the same updates.
    updateOffset: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export const TelegramAccount = model("TelegramAccount", TelegramAccountSchema);

/**
 * The singleton account document, created on first access.
 *
 * @see src/lib/singletonDocument.js — the API and the worker boot together, so
 *   this is genuinely raced on a fresh install.
 * @returns {Promise<object>} a lean document — includes the token, so callers
 *   must not pass it straight to a response
 */
export async function getTelegramAccount() {
  return getOrCreateSingleton(TelegramAccount);
}

/**
 * @param {object} fields
 * @returns {Promise<object>}
 */
export async function updateTelegramAccount(fields) {
  return TelegramAccount.findOneAndUpdate(
    { key: "default" },
    { $set: fields },
    { upsert: true, returnDocument: "after", lean: true },
  );
}
