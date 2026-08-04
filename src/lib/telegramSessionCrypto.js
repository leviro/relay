/**
 * At-rest encryption for the Telegram personal-account session string.
 *
 * That string is a bearer credential — anyone holding it can act as the
 * connected Telegram account with no further authentication, the same way a
 * leaked Telegram bot token is full control of the bot (see telegramApi.js).
 *
 * The mechanics live in secretCrypto.js, which does the same job for backup
 * destination credentials. This module is the Telegram-specific purpose
 * (= scrypt salt) plus a name that says what it protects. The salt string is
 * load-bearing: changing it would make every already-stored session
 * undecryptable.
 */

import { decryptSecret, encryptSecret } from "./secretCrypto.js";

const PURPOSE = "telegram-user-session";

/**
 * @param {string} plaintext
 * @returns {string} `iv:authTag:ciphertext`, all hex — safe to store as one field
 */
export function encryptSessionString(plaintext) {
  return encryptSecret(plaintext, PURPOSE);
}

/**
 * @param {string} stored the value produced by {@link encryptSessionString}
 * @returns {string}
 */
export function decryptSessionString(stored) {
  try {
    return decryptSecret(stored, PURPOSE);
  } catch (error) {
    // Keep the historical message: callers and tests distinguish "this field
    // is not a ciphertext at all" from a genuine decryption failure.
    if (error.message === "Malformed stored secret") {
      throw new Error("Malformed stored Telegram session");
    }
    throw error;
  }
}

export default { encryptSessionString, decryptSessionString };
