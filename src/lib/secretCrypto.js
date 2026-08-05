/**
 * At-rest encryption for third-party credentials.
 *
 * Cloud storage credentials are bearer secrets: an S3 access key pair or a
 * Google Drive refresh token is full access to whatever they were issued for,
 * with no further authentication. The app needs them in plaintext at send
 * time, so they cannot be hashed — they are stored as AES-256-GCM ciphertext
 * instead, keyed off `config.sessionSecret`, the same secret that already
 * signs worker commands (commandAuth.js). No new required configuration.
 *
 * Each caller passes its own `purpose`, which becomes the scrypt salt. A
 * ciphertext encrypted for one purpose therefore cannot be decrypted under
 * another even though both derive from the same application secret, so a bug
 * that mixes up two credential stores fails loudly instead of silently
 * decrypting the wrong secret.
 *
 * GCM is authenticated: a tampered or truncated ciphertext throws on decrypt
 * rather than returning garbage.
 */

import crypto from "node:crypto";
import { config } from "./config.js";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

/** scrypt is deliberately slow, so derived keys are cached per purpose. */
const keyCache = new Map();

/**
 * @param {string} purpose
 * @returns {Buffer} a 32-byte key
 */
function encryptionKey(purpose) {
  let key = keyCache.get(purpose);
  if (!key) {
    // scrypt, not a raw slice of the secret, so the derived key is full
    // entropy regardless of how `sessionSecret` was chosen.
    key = crypto.scryptSync(config.sessionSecret, purpose, 32);
    keyCache.set(purpose, key);
  }
  return key;
}

/**
 * @param {string} plaintext
 * @param {string} purpose scrypt salt — must match on decrypt
 * @returns {string} `iv:authTag:ciphertext`, all hex — safe to store as one field
 */
export function encryptSecret(plaintext, purpose) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, encryptionKey(purpose), iv);
  const ciphertext = Buffer.concat([
    cipher.update(String(plaintext ?? ""), "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return [iv, authTag, ciphertext].map((buf) => buf.toString("hex")).join(":");
}

/**
 * @param {string} stored the value produced by {@link encryptSecret}
 * @param {string} purpose the same salt used to encrypt
 * @returns {string}
 * @throws when the value is malformed, or was encrypted under another secret
 *   or purpose
 */
export function decryptSecret(stored, purpose) {
  const [ivHex, authTagHex, ciphertextHex] = String(stored ?? "").split(":");
  if (!ivHex || !authTagHex || !ciphertextHex) {
    throw new Error("Malformed stored secret");
  }
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    encryptionKey(purpose),
    Buffer.from(ivHex, "hex"),
  );
  decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, "hex")),
    decipher.final(),
  ]).toString("utf8");
}

/**
 * Encrypt every value of an object, leaving its keys readable.
 *
 * Credentials arrive as a bag of named fields (`accessKeyId`, `bucket`,
 * `refreshToken`, …) whose shape differs per provider. Encrypting per value
 * rather than the whole object keeps the field names queryable and lets a
 * partial update rewrite one field without re-supplying the rest.
 *
 * @param {Record<string, unknown>} values
 * @param {string} purpose
 * @returns {Record<string, string>}
 */
export function encryptSecretMap(values, purpose) {
  const out = {};
  for (const [key, value] of Object.entries(values ?? {})) {
    if (value === undefined || value === null || value === "") continue;
    out[key] = encryptSecret(String(value), purpose);
  }
  return out;
}

/**
 * @param {Record<string, string>} values
 * @param {string} purpose
 * @returns {Record<string, string>}
 */
export function decryptSecretMap(values, purpose) {
  const out = {};
  for (const [key, value] of Object.entries(values ?? {})) {
    out[key] = decryptSecret(value, purpose);
  }
  return out;
}

/**
 * A non-reversible preview of a secret, for showing "which key is configured"
 * without showing the key. Anything short enough to be guessable from its ends
 * reveals nothing at all.
 *
 * @param {string} value
 * @returns {string}
 */
export function secretHint(value) {
  const raw = String(value ?? "");
  if (raw.length < 12) return "••••";
  return `${raw.slice(0, 4)}…${raw.slice(-4)}`;
}

export default {
  encryptSecret,
  decryptSecret,
  encryptSecretMap,
  decryptSecretMap,
  secretHint,
};
