/**
 * At-rest encryption for the stored WhatsApp (Baileys) session.
 *
 * The `baileysauth` collection holds the paired device's Noise keys, its
 * Signal identity and every pre-key. Anyone who can read those rows can
 * impersonate the operator's WhatsApp account: read their chats and send as
 * them, without ever scanning a QR. A MongoDB dump, a backup archive or a
 * shared managed cluster is therefore a full account compromise, which is why
 * the values are AES-256-GCM ciphertext rather than the JSON Baileys hands us.
 *
 * The key is `WA_SESSION_ENCRYPTION_KEY`, falling back to `SESSION_SECRET` so
 * an installation that never sets it keeps reading what it already wrote.
 * Either way the key is load-bearing: it is not derived from anything stored
 * alongside the data, so **changing it makes every stored key undecryptable**
 * and the only recovery is deleting the session and pairing again. That is
 * reported as {@link WaSessionDecryptionError} rather than treated as "no
 * session", because silently starting a fresh pairing hides the real cause
 * behind an unexplained QR code.
 *
 * Rows written before this module existed are plaintext JSON. They are still
 * read (see {@link looksEncrypted}) and re-encrypted the next time Baileys
 * writes them, so upgrading does not cost a re-pair.
 */

import { config } from "./config.js";
import { decryptSecret, encryptSecret } from "./secretCrypto.js";

/** scrypt salt. Distinct from every other purpose in the app. */
const PURPOSE = "baileys-auth-state";

/** `iv:authTag:ciphertext`, all hex — what {@link encryptSecret} produces. */
const CIPHERTEXT_SHAPE = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/;

/**
 * Thrown when a stored credential cannot be decrypted. Carries a stable
 * `code` so the worker can report "wrong encryption key" to the dashboard
 * instead of a driver message.
 */
export class WaSessionDecryptionError extends Error {
  /**
   * @param {string} key the `baileysauth` row that failed
   * @param {unknown} [cause]
   */
  constructor(key, cause) {
    super(
      `The stored WhatsApp session could not be decrypted (record "${key}"). ` +
        `This happens when ${
          config.waSessionKeyIsDedicated
            ? "WA_SESSION_ENCRYPTION_KEY"
            : "SESSION_SECRET"
        } changed since the session was paired.`,
    );
    this.name = "WaSessionDecryptionError";
    this.code = "wa_session_decrypt_failed";
    this.recordKey = key;
    this.cause = cause;
  }
}

/**
 * Whether a stored value is ciphertext this module produced, as opposed to a
 * plaintext row written before encryption was introduced.
 *
 * Baileys serialises every value as JSON, so a legacy row always starts with
 * `{`, `[` or `"` — none of which can begin a hex IV. The test is on the
 * ciphertext shape rather than on "is it JSON", so a value that is neither is
 * treated as ciphertext and fails loudly on decrypt instead of being handed to
 * `JSON.parse` as garbage.
 *
 * @param {string} value
 * @returns {boolean}
 */
export function looksEncrypted(value) {
  return CIPHERTEXT_SHAPE.test(String(value ?? ""));
}

/**
 * @param {string} serialized the JSON Baileys asked us to persist
 * @returns {string} ciphertext
 */
export function encryptSessionValue(serialized) {
  return encryptSecret(serialized, PURPOSE, config.waSessionEncryptionKey);
}

/**
 * @param {string} stored the value read back from MongoDB
 * @param {string} key the record name, for the error message
 * @returns {string} the original JSON
 * @throws {WaSessionDecryptionError}
 */
export function decryptSessionValue(stored, key) {
  // A legacy plaintext row predates encryption; it is returned as-is and gets
  // rewritten as ciphertext the next time Baileys saves it.
  if (!looksEncrypted(stored)) return stored;
  try {
    return decryptSecret(stored, PURPOSE, config.waSessionEncryptionKey);
  } catch (error) {
    throw new WaSessionDecryptionError(key, error);
  }
}

export default {
  WaSessionDecryptionError,
  looksEncrypted,
  encryptSessionValue,
  decryptSessionValue,
};
