/**
 * At-rest encryption for the Telegram bot token.
 *
 * That token is a bearer credential — anyone holding it has full control of
 * the bot, the same way a leaked Telegram user session string is full
 * control of the personal account (see telegramSessionCrypto.js). It used to
 * be stored as plaintext in the `telegramaccounts` collection, which meant a
 * database dump — and every backup archive, which dumps collections through
 * the driver — carried a live bot token in the clear.
 *
 * The mechanics live in secretCrypto.js, which does the same job for backup
 * destination credentials. This module is the Telegram-specific purpose
 * (= scrypt salt) plus a name that says what it protects. The salt string is
 * load-bearing: changing it would make every already-stored token
 * undecryptable. Do not rotate it; do not reuse it for another credential.
 *
 * Rows written before encryption are plaintext. They are still read (see
 * {@link decryptBotToken}) and re-encrypted by the one-time migration in
 * src/models/TelegramAccount.js, so upgrading costs no re-pair.
 */

import { decryptSecret, encryptSecret } from "./secretCrypto.js";

/** scrypt salt. Distinct from every other purpose in the app. */
export const TELEGRAM_BOT_TOKEN_PURPOSE = "telegram-bot-token";

/** `iv:authTag:ciphertext`, all hex — what {@link encryptSecret} produces. */
const CIPHERTEXT_SHAPE = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/;

/**
 * Whether a stored value is ciphertext this module produced, as opposed to a
 * plaintext token written before encryption was introduced.
 *
 * A bot token is `<digits>:<base64url>`, so a legacy row never matches the
 * hex `iv:authTag:ciphertext` shape. The test is on the ciphertext shape
 * rather than on "is it a token", so a value that is neither is treated as
 * ciphertext and fails loudly on decrypt instead of being handed to Telegram
 * as garbage.
 *
 * @param {string} value
 * @returns {boolean}
 */
export function looksEncryptedBotToken(value) {
  return CIPHERTEXT_SHAPE.test(String(value ?? ""));
}

/**
 * @param {string} plaintext
 * @returns {string} ciphertext
 */
export function encryptBotToken(plaintext) {
  return encryptSecret(plaintext, TELEGRAM_BOT_TOKEN_PURPOSE);
}

/**
 * @param {string} stored the value read back from MongoDB
 * @returns {string} the plaintext token
 * @throws when a ciphertext-shaped value cannot be decrypted under the
 *   configured secret — a wrong key, not a missing token
 */
export function decryptBotToken(stored) {
  if (!stored) return stored;
  // A legacy plaintext row predates encryption; it is returned as-is and gets
  // re-encrypted by the migration in src/models/TelegramAccount.js.
  if (!looksEncryptedBotToken(stored)) return stored;
  try {
    return decryptSecret(stored, TELEGRAM_BOT_TOKEN_PURPOSE);
  } catch (error) {
    // Keep a distinct message: callers and tests distinguish "this field is
    // not a ciphertext at all" from a genuine decryption failure.
    if (error.message === "Malformed stored secret") {
      throw new Error("Malformed stored Telegram bot token");
    }
    throw error;
  }
}

export default {
  TELEGRAM_BOT_TOKEN_PURPOSE,
  looksEncryptedBotToken,
  encryptBotToken,
  decryptBotToken,
};
