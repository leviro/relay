/**
 * Baileys SQLite Auth Adapter
 *
 * Implements AuthenticationState interface using SQLite
 */

import { BufferJSON, initAuthCreds, proto } from "@whiskeysockets/baileys";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("baileys-auth");

/**
 * SQLite Auth State Adapter
 *
 * @param {import('better-sqlite3').Database} db
 * @returns {Promise<{ state: import('@whiskeysockets/baileys').AuthenticationState, saveCreds: () => Promise<void> }>}
 */
export async function useSQLiteAuthState(db) {
  // Prepare statements
  const readStmt = db.prepare("SELECT value FROM baileys_auth WHERE key = ?");
  const writeStmt = db.prepare(
    "INSERT OR REPLACE INTO baileys_auth (key, value) VALUES (?, ?)"
  );
  const deleteStmt = db.prepare("DELETE FROM baileys_auth WHERE key = ?");

  // Helper to read JSON data
  const readData = (key) => {
    try {
      const row = readStmt.get(key);
      if (row) {
        return JSON.parse(row.value, BufferJSON.reviver);
      }
    } catch (error) {
      logger.error({ err: error }, `Failed to read auth data for key ${key}`);
    }
    return null;
  };

  // Helper to write JSON data
  const writeData = (key, data) => {
    try {
      writeStmt.run(key, JSON.stringify(data, BufferJSON.replacer));
    } catch (error) {
      logger.error({ err: error }, `Failed to write auth data for key ${key}`);
    }
  };

  // Helper to delete data
  const removeData = (key) => {
    try {
      deleteStmt.run(key);
    } catch (error) {
      logger.error({ err: error }, `Failed to delete auth data for key ${key}`);
    }
  };

  // Load or initialize credentials
  const creds = readData("creds") || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          for (const id of ids) {
            const key = `${type}-${id}`;
            const value = readData(key);
            if (type === "app-state-sync-key" && value) {
              data[id] = proto.Message.AppStateSyncKeyData.fromObject(value);
            } else if (value) {
              data[id] = value;
            }
          }
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const type in data) {
            for (const id in data[type]) {
              const key = `${type}-${id}`;
              const value = data[type][id];
              if (value) {
                writeData(key, value);
              } else {
                removeData(key);
              }
            }
          }
        },
      },
    },
    saveCreds: async () => {
      writeData("creds", creds);
    },
  };
}
