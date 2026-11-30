/**
 * TelegramAccount Model
 *
 * The bot this app sends through. Single-document pattern, like Settings.
 *
 * The token is a credential: it is stored here so the worker can read it
 * without an env-var restart, but it is never projected into a DTO and never
 * returned by any endpoint — the UI only ever sees the bot's identity and a
 * masked hint.
 *
 * The token is stored as AES-256-GCM ciphertext (see
 * src/lib/telegramBotTokenCrypto.js, purpose `telegram-bot-token`) and the
 * field is `select: false`, so a query has to ask for it explicitly. Code
 * that needs the plaintext reads it through {@link getActiveToken} in
 * src/services/telegramApi.js (which checks `isActive` too) or through
 * {@link decryptStoredBotToken} on a document already loaded with
 * `+botToken`. Nothing else should touch the raw field: `getTelegramAccount`
 * returns the stored (ciphertext) value, and `updateTelegramAccount`
 * encrypts a plaintext token on write.
 *
 * Rows written before encryption hold the token in plaintext. They are still
 * readable and are re-encrypted in place by {@link migratePlaintextBotToken},
 * which runs when a read observes a plaintext token — the same shape as the
 * Baileys `migratePlaintextRecords` sweep.
 */

import mongoose from "mongoose";
import { createLogger } from "../lib/logger.js";
import {
  decryptBotToken,
  encryptBotToken,
  looksEncryptedBotToken,
} from "../lib/telegramBotTokenCrypto.js";

const { Schema, model } = mongoose;

const logger = createLogger("telegram-account");

const TelegramAccountSchema = new Schema(
  {
    key: { type: String, default: "default", unique: true },

    // AES-256-GCM ciphertext (purpose `telegram-bot-token`). Plaintext rows
    // written before encryption are migrated by migratePlaintextBotToken().
    botToken: { type: String, select: false },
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
 * Re-encrypt a plaintext bot token left over from before encryption, in
 * place, so an upgrade does not leave a live credential readable until the
 * operator happens to reconnect the bot.
 *
 * There is deliberately no once-per-process flag here (unlike the Baileys
 * sweep, which scans a growing collection): the check is one indexed read of
 * a single document, and a flag set on a clean read would never notice a
 * plaintext token that arrived later — a restored pre-encryption backup, for
 * example. `getTelegramAccount()` only calls this when the document it just
 * loaded actually holds plaintext, so the common path costs nothing extra.
 *
 * The write is a compare-and-set on the exact value just read: if another
 * writer replaced the token between the read and the update (a reconnect,
 * or a second process running this same migration), the filter matches
 * nothing and the newer value is left intact instead of being overwritten
 * with a re-encryption of the stale plaintext. A lost race returns 0, the
 * same as "nothing to migrate".
 *
 * @returns {Promise<number>} 1 when a row was upgraded, 0 otherwise
 */
export async function migratePlaintextBotToken() {
  try {
    const doc = await TelegramAccount.findOne({ key: "default" })
      .select({ botToken: 1 })
      .lean();
    if (!doc?.botToken || looksEncryptedBotToken(doc.botToken)) {
      return 0;
    }
    const ciphertext = encryptBotToken(doc.botToken);
    const result = await TelegramAccount.updateOne(
      { key: "default", botToken: doc.botToken },
      { $set: { botToken: ciphertext } },
    );
    if (result.modifiedCount !== 1) {
      logger.warn(
        "Telegram bot token changed while migrating it — leaving the newer value intact",
      );
      return 0;
    }
    logger.info("Encrypted legacy plaintext Telegram bot token");
    return 1;
  } catch (error) {
    // A failed migration leaves the row readable and working; it must not
    // stop the caller — the token still decrypts, and the next read retries.
    logger.error({ err: error }, "Failed to encrypt legacy Telegram bot token");
    return 0;
  }
}

/**
 * The plaintext token for a document already loaded with `+botToken`, or
 * `null` when none is stored.
 *
 * @param {object|null} doc a lean TelegramAccount document
 * @returns {string|null}
 */
export function decryptStoredBotToken(doc) {
  if (!doc?.botToken) return null;
  return decryptBotToken(doc.botToken);
}

/**
 * The singleton account document, created on first access.
 *
 * Loads `+botToken` explicitly because the field is `select: false` — the
 * worker needs the stored value, and no other reader should have to remember
 * the projection. The value on the returned document is the stored
 * ciphertext, not the plaintext: decrypt it with {@link decryptStoredBotToken}
 * (or use `getActiveToken()` in src/services/telegramApi.js, which also
 * checks `isActive`).
 *
 * @see src/lib/singletonDocument.js — the API and the worker boot together, so
 *   this is genuinely raced on a fresh install.
 * @returns {Promise<object>} a lean document — includes the token, so callers
 *   must not pass it straight to a response
 */
export async function getTelegramAccount() {
  let doc = await TelegramAccount.findOne({ key: "default" })
    .select("+botToken")
    .lean();
  if (!doc) {
    try {
      // `$setOnInsert` writes nothing to an existing document, so a caller
      // that lost the race does not reset what the winner stored. See
      // src/lib/singletonDocument.js for why the duplicate-key retry exists.
      doc = await TelegramAccount.findOneAndUpdate(
        { key: "default" },
        { $setOnInsert: { key: "default" } },
        { upsert: true, returnDocument: "after", lean: true },
      )
        .select("+botToken")
        .lean();
    } catch (error) {
      if (error?.code !== 11000) throw error;
      doc = await TelegramAccount.findOne({ key: "default" })
        .select("+botToken")
        .lean();
    }
  }
  // A read that observes a plaintext token re-encrypts it in place, so a
  // legacy row — including one restored from an old backup — does not stay
  // readable. The common case (already ciphertext, or no token) costs no
  // extra query; see migratePlaintextBotToken.
  if (doc?.botToken && !looksEncryptedBotToken(doc.botToken)) {
    await migratePlaintextBotToken();
  }
  return doc;
}

/**
 * Store new account fields, encrypting a plaintext token on write.
 *
 * `options.expectedStoredBotToken` makes a token replacement a
 * compare-and-set: the update only applies when the stored token is still
 * exactly the value the caller last read, so a racing replacement is never
 * clobbered — the loser gets `null` back and the winner's token stands.
 * Without it (an operator reconnect or disconnect, which is an explicit
 * replace) the update applies unconditionally, as before.
 *
 * @param {object} fields
 * @param {{expectedStoredBotToken?: string|null}} [options]
 * @returns {Promise<object|null>} the updated document, or `null` when a
 *   compare-and-set found the stored token had changed
 */
export async function updateTelegramAccount(fields, options = {}) {
  const update = { ...fields };
  // A plaintext token is encrypted on write, so no caller can store one by
  // accident. A value that is already ciphertext (e.g. a re-save of a loaded
  // document) is left alone — encrypting twice would make it undecryptable.
  // `null` clears the token, on disconnect.
  if (
    typeof update.botToken === "string" &&
    update.botToken &&
    !looksEncryptedBotToken(update.botToken)
  ) {
    update.botToken = encryptBotToken(update.botToken);
  }
  if (options.expectedStoredBotToken !== undefined) {
    // No upsert here: creating the document would defeat the comparison —
    // there is no stored value to compare against on a fresh install.
    const replaced = await TelegramAccount.findOneAndUpdate(
      { key: "default", botToken: options.expectedStoredBotToken },
      { $set: update },
      { upsert: false, returnDocument: "after", lean: true },
    );
    if (!replaced) {
      logger.warn(
        "Telegram bot token changed since it was read — not overwriting the newer value",
      );
      return null;
    }
    return replaced;
  }
  return TelegramAccount.findOneAndUpdate(
    { key: "default" },
    { $set: update },
    { upsert: true, returnDocument: "after", lean: true },
  );
}
