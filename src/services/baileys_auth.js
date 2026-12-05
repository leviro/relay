/**
 * Baileys MongoDB Auth Adapter
 *
 * Stores the paired device's credentials and Signal keys as key-value pairs in
 * the `baileysauth` collection, encrypted at rest — see
 * [lib/waSessionCrypto.js](../lib/waSessionCrypto.js) for why, and for what
 * happens when the key changes.
 *
 * A read that cannot be decrypted **throws**. Every other failure here is
 * logged and swallowed, because Baileys treats a missing pre-key as "generate
 * another one"; a wrong encryption key is different in kind. Returning `null`
 * for it would look exactly like an unpaired install, and the operator would
 * be shown a QR code with no hint that a decryptable session is sitting in the
 * database behind it.
 */

import { BufferJSON, initAuthCreds, proto } from "baileys";
import mongoose from "mongoose";
import { createLogger } from "../lib/logger.js";
import {
  decryptSessionValue,
  encryptSessionValue,
  looksEncrypted,
  WaSessionDecryptionError,
} from "../lib/waSessionCrypto.js";

const logger = createLogger("baileys-auth");

// Simple key-value store model for Baileys auth state
const BaileysAuthSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    // AES-256-GCM ciphertext. Rows written before encryption was introduced
    // hold plaintext JSON and are upgraded in place on the next write.
    value: { type: String, required: true },
    encrypted: { type: Boolean, default: true },
  },
  { timestamps: false },
);

// Avoid re-compiling model on hot-reload
const BaileysAuth =
  mongoose.models.BaileysAuth ||
  mongoose.model("BaileysAuth", BaileysAuthSchema);

const readData = async (key) => {
  let row;
  try {
    row = await BaileysAuth.findOne({ key }).lean();
  } catch (err) {
    logger.error({ err }, `Failed to read auth data for key ${key}`);
    return null;
  }
  if (!row) return null;

  // Deliberately outside the try above: a decryption failure is a
  // configuration error the caller has to see, not a missing record.
  const plaintext = decryptSessionValue(row.value, key);
  try {
    return JSON.parse(plaintext, BufferJSON.reviver);
  } catch (err) {
    logger.error({ err }, `Corrupt auth record for key ${key}`);
    return null;
  }
};

/**
 * Closed session slots kept per contact, besides the open one. libsignal keeps
 * up to 40 and tries every one of them on decrypt, newest-used first; in
 * practice a late message only ever lands on the last few, and the rest were
 * 90% of every busy `session-*` row.
 */
const MAX_CLOSED_SESSIONS = 3;

/**
 * Drop closed session slots beyond the {@link MAX_CLOSED_SESSIONS} most
 * recently used. The open slot (`indexInfo.closed === -1`) is never touched,
 * and a slot whose shape we don't recognise is kept.
 *
 * @param {Record<string, any>} sessions `value._sessions`
 */
function trimClosedSessions(sessions) {
  const closed = [];
  for (const [id, sess] of Object.entries(sessions)) {
    const info = sess?.indexInfo;
    if (!info || typeof info.closed !== "number" || info.closed === -1)
      continue;
    closed.push([id, Math.max(info.used || 0, info.closed || 0)]);
  }
  if (closed.length <= MAX_CLOSED_SESSIONS) return;
  closed.sort((a, b) => b[1] - a[1]);
  for (const [id] of closed.slice(MAX_CLOSED_SESSIONS)) delete sessions[id];
}

/**
 * libsignal leaves spent receive-chains on a session record after their chain
 * key is consumed. They carry no key material, but they stay in the record, so
 * a busy contact's `session-*` row grew to hundreds of KB and was rewritten —
 * encrypted, whole — on every message. A chain with no `chainKey.key` can never
 * ratchet again: its leftover `messageKeys` are dropped, and once it holds
 * nothing it is removed. Chains that still hold a key are left untouched.
 * Old closed session slots are trimmed first (see {@link trimClosedSessions}).
 *
 * Mutates and returns `value`. Anything that is not a session record passes
 * through unchanged.
 *
 * @param {any} value the object Baileys asked us to persist for a `session-*`
 * @returns {any}
 */
export function pruneSessionValue(value) {
  if (!value || typeof value !== "object" || !value._sessions) return value;
  trimClosedSessions(value._sessions);
  for (const sess of Object.values(value._sessions)) {
    if (!sess || typeof sess !== "object" || !sess._chains) continue;
    for (const id of Object.keys(sess._chains)) {
      const chain = sess._chains[id];
      const hasKey = chain?.chainKey?.key != null;
      if (
        !hasKey &&
        chain?.messageKeys &&
        typeof chain.messageKeys === "object"
      ) {
        chain.messageKeys = {};
      }
      const spent = chain?.messageKeys
        ? Object.keys(chain.messageKeys).length === 0
        : true;
      if (!hasKey && spent) delete sess._chains[id];
    }
  }
  return value;
}

const writeData = async (key, data) => {
  try {
    const prepared = key.startsWith("session-")
      ? pruneSessionValue(data)
      : data;
    await BaileysAuth.findOneAndUpdate(
      { key },
      {
        value: encryptSessionValue(
          JSON.stringify(prepared, BufferJSON.replacer),
        ),
        encrypted: true,
      },
      { upsert: true },
    );
  } catch (err) {
    logger.error({ err }, `Failed to write auth data for key ${key}`);
  }
};

const removeData = async (key) => {
  try {
    await BaileysAuth.deleteOne({ key });
  } catch (err) {
    logger.error({ err }, `Failed to delete auth data for key ${key}`);
  }
};

/**
 * Whether this process has already swept the collection for plaintext. A
 * paired account holds one pre-key record per conversation, so the sweep is a
 * full scan of a collection that grows with use — worth doing on the first
 * connect after an upgrade, not on every reconnect for the rest of the day.
 * Only a clean run sets it, so a failure is retried.
 */
let plaintextSweepDone = false;

/**
 * Re-encrypt any rows still holding plaintext from before this app encrypted
 * its session, so an upgrade does not leave the credentials readable until
 * Baileys happens to rewrite each one.
 *
 * @returns {Promise<number>} rows upgraded
 */
async function migratePlaintextRecords() {
  if (plaintextSweepDone) return 0;

  let upgraded = 0;
  try {
    const rows = await BaileysAuth.find({ encrypted: { $ne: true } })
      .select({ key: 1, value: 1 })
      .lean();

    const operations = rows.map((row) => {
      // A row can be ciphertext already and only mislabelled, if a previous
      // sweep was interrupted between the write and the flag.
      const set = looksEncrypted(row.value)
        ? { encrypted: true }
        : { value: encryptSessionValue(row.value), encrypted: true };
      if (set.value) upgraded += 1;
      return { updateOne: { filter: { key: row.key }, update: { $set: set } } };
    });

    if (operations.length > 0) {
      await BaileysAuth.bulkWrite(operations, { ordered: false });
    }
    plaintextSweepDone = true;
  } catch (err) {
    // A failed migration leaves the rows readable and working; it must not
    // stop the connection.
    logger.error({ err }, "Failed to encrypt legacy Baileys auth records");
    return 0;
  }
  if (upgraded > 0) {
    logger.info(`Encrypted ${upgraded} legacy Baileys auth records`);
  }
  return upgraded;
}

/**
 * MongoDB auth state for Baileys — no parameters needed.
 *
 * @throws {WaSessionDecryptionError} when the stored credentials exist but
 *   cannot be decrypted under the configured key.
 */
export async function useMongoDBAuthState() {
  await migratePlaintextRecords();
  const creds = (await readData("creds")) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          for (const id of ids) {
            const value = await readData(`${type}-${id}`);
            if (type === "app-state-sync-key" && value) {
              data[id] = proto.Message.AppStateSyncKeyData.fromObject(value);
            } else if (value) {
              data[id] = value;
            }
          }
          return data;
        },
        set: async (data) => {
          for (const type in data) {
            for (const id in data[type]) {
              const value = data[type][id];
              if (value) {
                await writeData(`${type}-${id}`, value);
              } else {
                await removeData(`${type}-${id}`);
              }
            }
          }
        },
      },
    },
    saveCreds: async () => {
      await writeData("creds", creds);
    },
  };
}

/**
 * Wipe all stored Baileys credentials and signal keys.
 * Used by deleteSession() so that the next connect starts cold (fresh QR)
 * instead of trying to resume a revoked session and getting 401.
 */
export async function clearAuthState() {
  try {
    const { deletedCount } = await BaileysAuth.deleteMany({});
    logger.info(`Cleared ${deletedCount} Baileys auth records`);
    return deletedCount;
  } catch (err) {
    logger.error({ err }, "Failed to clear Baileys auth state");
    throw err;
  }
}

export { WaSessionDecryptionError };
