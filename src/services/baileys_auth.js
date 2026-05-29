/**
 * Baileys MongoDB Auth Adapter
 * Replaces useSQLiteAuthState with a MongoDB-backed implementation
 * Stores credentials as key-value pairs in the 'baileysauth' collection
 */
import mongoose from "mongoose";
import { BufferJSON, initAuthCreds, proto } from "@itsliaaa/baileys";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("baileys-auth");

// Simple key-value store model for Baileys auth state
const BaileysAuthSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: String, required: true },
  },
  { timestamps: false },
);

// Avoid re-compiling model on hot-reload
const BaileysAuth =
  mongoose.models.BaileysAuth ||
  mongoose.model("BaileysAuth", BaileysAuthSchema);

const readData = async (key) => {
  try {
    const row = await BaileysAuth.findOne({ key }).lean();
    if (row) return JSON.parse(row.value, BufferJSON.reviver);
  } catch (err) {
    logger.error({ err }, `Failed to read auth data for key ${key}`);
  }
  return null;
};

const writeData = async (key, data) => {
  try {
    await BaileysAuth.findOneAndUpdate(
      { key },
      { value: JSON.stringify(data, BufferJSON.replacer) },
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
 * MongoDB Auth State for Baileys
 * Drop-in replacement for useSQLiteAuthState — no parameters needed
 */
export async function useMongoDBAuthState() {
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

// Keep backward-compat name
export const useSQLiteAuthState = useMongoDBAuthState;
