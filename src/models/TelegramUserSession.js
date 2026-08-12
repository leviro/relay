/**
 * TelegramUserSession Model
 *
 * The connected Telegram *personal account* (MTProto, via login with a phone
 * number), as opposed to the bot in TelegramAccount.js. Single-document
 * pattern, like TelegramAccount and Settings.
 *
 * `encryptedSession` is a bearer credential for the whole Telegram account —
 * see telegramSessionCrypto.js for why it's never stored in plaintext and
 * never projected into a DTO or returned by any endpoint.
 */

import mongoose from "mongoose";
import { getOrCreateSingleton } from "../lib/singletonDocument.js";

const { Schema, model } = mongoose;

const TelegramUserSessionSchema = new Schema(
  {
    key: { type: String, default: "default", unique: true },

    encryptedSession: { type: String },

    userId: { type: String },
    phoneNumber: { type: String },
    username: { type: String },
    firstName: { type: String },
    lastName: { type: String },

    isActive: { type: Boolean, default: false },
    lastConnectedAt: { type: Date },
    lastSyncAt: { type: Date },
  },
  { timestamps: true },
);

export const TelegramUserSession = model(
  "TelegramUserSession",
  TelegramUserSessionSchema,
);

/**
 * The singleton session document, created on first access.
 *
 * @see src/lib/singletonDocument.js — the API and the worker boot together, so
 *   this is genuinely raced on a fresh install.
 * @returns {Promise<object>} a lean document — includes the encrypted
 *   session, so callers must not pass it straight to a response
 */
export async function getTelegramUserSession() {
  return getOrCreateSingleton(TelegramUserSession);
}

/**
 * @param {object} fields
 * @returns {Promise<object>}
 */
export async function updateTelegramUserSession(fields) {
  return TelegramUserSession.findOneAndUpdate(
    { key: "default" },
    { $set: fields },
    { upsert: true, returnDocument: "after", lean: true },
  );
}

/**
 * Wipe the stored session so the next connect starts cold.
 *
 * @returns {Promise<void>}
 */
export async function clearTelegramUserSession() {
  await TelegramUserSession.findOneAndUpdate(
    { key: "default" },
    {
      $set: { isActive: false },
      $unset: {
        encryptedSession: "",
        userId: "",
        phoneNumber: "",
        username: "",
        firstName: "",
        lastName: "",
      },
    },
    { upsert: true },
  );
}
