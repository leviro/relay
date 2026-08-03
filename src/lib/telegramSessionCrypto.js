/**
 * At-rest encryption for the Telegram personal-account session string.
 *
 * That string is a bearer credential — anyone holding it can act as the
 * connected Telegram account with no further authentication, the same way a
 * leaked Telegram bot token is full control of the bot (see telegramApi.js).
 * It is therefore never stored in MongoDB as plaintext, only as an
 * AES-256-GCM ciphertext keyed off `config.sessionSecret` — the same secret
 * that already signs worker commands (commandAuth.js), so this adds no new
 * required configuration.
 */

import crypto from "node:crypto";
import { config } from "./config.js";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

let cachedKey = null;
function encryptionKey() {
  if (!cachedKey) {
    // scrypt, not a raw slice of the secret, so the derived key is full
    // entropy regardless of how `sessionSecret` was chosen.
    cachedKey = crypto.scryptSync(
      config.sessionSecret,
      "telegram-user-session",
      32,
    );
  }
  return cachedKey;
}

/**
 * @param {string} plaintext
 * @returns {string} `iv:authTag:ciphertext`, all hex — safe to store as one field
 */
export function encryptSessionString(plaintext) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(String(plaintext ?? ""), "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return [iv, authTag, ciphertext].map((buf) => buf.toString("hex")).join(":");
}

/**
 * @param {string} stored the `iv:authTag:ciphertext` produced by {@link encryptSessionString}
 * @returns {string}
 */
export function decryptSessionString(stored) {
  const [ivHex, authTagHex, ciphertextHex] = String(stored ?? "").split(":");
  if (!ivHex || !authTagHex || !ciphertextHex) {
    throw new Error("Malformed stored Telegram session");
  }
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    encryptionKey(),
    Buffer.from(ivHex, "hex"),
  );
  decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, "hex")),
    decipher.final(),
  ]).toString("utf8");
}

export default { encryptSessionString, decryptSessionString };
