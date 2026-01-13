/**
 * Logs Service
 *
 * Data access layer for system logs
 */

import { getDb } from "../database/index.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("logs-service");

/**
 * Get logs with optional filtering and pagination
 */
export function getLogs({ level = null, limit = 50, offset = 0 } = {}) {
  try {
    const db = getDb();

    let query = "SELECT * FROM logs";
    const params = [];

    if (level) {
      query += " WHERE level = ?";
      params.push(level);
    }

    query += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
    params.push(limit, offset);

    return db.prepare(query).all(...params);
  } catch (error) {
    logger.error("Error fetching logs:", error.message || error);
    throw error;
  }
}

/**
 * Get total log count (for pagination)
 */
export function getLogsCount(level = null) {
  try {
    const db = getDb();

    if (level) {
      return db
        .prepare("SELECT COUNT(*) as count FROM logs WHERE level = ?")
        .get(level).count;
    }

    return db.prepare("SELECT COUNT(*) as count FROM logs").get().count;
  } catch (error) {
    logger.error("Error fetching logs count:", error.message || error);
    throw error;
  }
}

/**
 * Get logs by level
 */
export function getLogsByLevel(level) {
  try {
    const db = getDb();
    return db
      .prepare("SELECT * FROM logs WHERE level = ? ORDER BY created_at DESC")
      .all(level);
  } catch (error) {
    logger.error("Error fetching logs by level:", error.message || error);
    throw error;
  }
}

/**
 * Clear old logs (older than specified days)
 */
export function clearOldLogs(days = 30) {
  try {
    const db = getDb();
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - days);

    const result = db
      .prepare("DELETE FROM logs WHERE created_at < ?")
      .run(cutoffDate.toISOString());

    return result.changes;
  } catch (error) {
    logger.error("Error clearing old logs:", error.message || error);
    throw error;
  }
}

export default {
  getLogs,
  getLogsCount,
  getLogsByLevel,
  clearOldLogs,
};
