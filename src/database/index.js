/**
 * Database Module — Stub
 * SQLite has been fully removed. This file is kept as a no-op stub
 * to avoid breaking any stray imports during the migration transition.
 * All data is now stored in MongoDB via Mongoose models.
 */

import { createLogger } from "../lib/logger.js";

const logger = createLogger("database");

export async function initDatabase() {
  logger.info("SQLite removed — all data is now in MongoDB");
}

export function getDb() {
  throw new Error(
    "SQLite has been removed. Use Mongoose models instead (src/models/).",
  );
}

export function closeDatabase() {
  // no-op
}

export default { initDatabase, getDb, closeDatabase };
