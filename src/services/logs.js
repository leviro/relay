/**
 * Logs Service
 *
 * Data access layer for system logs - reads from log files
 */

import fs from "fs";
import path from "path";
import readline from "readline";
import { createLogger, getLogsDir } from "../lib/logger.js";

const logger = createLogger("logs-service");

/**
 * Pino log level mapping
 */
const LOG_LEVELS = {
  10: "trace",
  20: "debug",
  30: "info",
  40: "warn",
  50: "error",
  60: "fatal",
};

/**
 * Reverse mapping: label to number
 */
const LEVEL_NUMBERS = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  warning: 40, // alias
  error: 50,
  fatal: 60,
};

/**
 * Get level label from numeric level
 */
export function getLevelLabel(level) {
  return LOG_LEVELS[level] || "unknown";
}

/**
 * Get level number from label
 */
export function getLevelNumber(label) {
  return LEVEL_NUMBERS[label?.toLowerCase()] || null;
}

/**
 * Get all log files with metadata
 */
export function getLogFiles() {
  try {
    const logsDir = getLogsDir();
    const files = fs.readdirSync(logsDir);

    return files
      .filter((file) => file.endsWith(".log"))
      .map((file) => {
        const filePath = path.join(logsDir, file);
        const stats = fs.statSync(filePath);
        return {
          name: file,
          path: filePath,
          size: stats.size,
          sizeFormatted: formatFileSize(stats.size),
          modifiedAt: stats.mtime,
          modifiedAtFormatted: stats.mtime.toLocaleString(),
        };
      })
      .sort((a, b) => b.modifiedAt - a.modifiedAt);
  } catch (error) {
    logger.error({ err: error }, "Error getting log files");
    return [];
  }
}

/**
 * Format file size in human-readable format
 */
function formatFileSize(bytes) {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
}

/**
 * Get logs from a specific file with filtering and pagination
 * Reads file in reverse order (newest first)
 */
export async function getLogsFromFile(
  filename,
  { level = null, limit = 100, offset = 0 } = {}
) {
  try {
    const logsDir = getLogsDir();
    const filePath = path.join(logsDir, filename);

    // Security: ensure file is in logs directory
    if (!filePath.startsWith(logsDir)) {
      throw new Error("Invalid file path");
    }

    if (!fs.existsSync(filePath)) {
      return { logs: [], total: 0, hasMore: false };
    }

    const fileContent = fs.readFileSync(filePath, "utf-8");
    const lines = fileContent.trim().split("\n").filter(Boolean);

    // Parse all lines and filter
    let logs = [];
    const levelNumber = level ? getLevelNumber(level) : null;

    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const logEntry = JSON.parse(lines[i]);

        // Add formatted level label
        logEntry.levelLabel = getLevelLabel(logEntry.level);

        // Filter by level if specified
        if (levelNumber !== null && logEntry.level !== levelNumber) {
          continue;
        }

        logs.push(logEntry);
      } catch {
        // Skip malformed lines
        continue;
      }
    }

    // Apply pagination
    const paginatedLogs = logs.slice(offset, offset + limit);

    return {
      logs: paginatedLogs,
      total: logs.length,
      hasMore: offset + limit < logs.length,
    };
  } catch (error) {
    logger.error({ err: error }, "Error reading log file");
    return { logs: [], total: 0, hasMore: false };
  }
}

/**
 * Get log file path for download
 */
export function getLogFilePath(filename) {
  const logsDir = getLogsDir();
  const filePath = path.join(logsDir, filename);

  // Security: ensure file is in logs directory
  if (!filePath.startsWith(logsDir)) {
    throw new Error("Invalid file path");
  }

  if (!fs.existsSync(filePath)) {
    return null;
  }

  return filePath;
}

/**
 * Delete a log file
 */
export function deleteLogFile(filename) {
  try {
    const logsDir = getLogsDir();
    const filePath = path.join(logsDir, filename);

    // Security: ensure file is in logs directory
    if (!filePath.startsWith(logsDir)) {
      throw new Error("Invalid file path");
    }

    // Prevent deleting .gitkeep
    if (filename === ".gitkeep") {
      throw new Error("Cannot delete .gitkeep");
    }

    if (!fs.existsSync(filePath)) {
      return false;
    }

    fs.unlinkSync(filePath);
    logger.info(`Deleted log file: ${filename}`);
    return true;
  } catch (error) {
    logger.error({ err: error }, "Error deleting log file");
    throw error;
  }
}

/**
 * Get total log count for a file (for pagination info)
 */
export async function getLogCount(filename, level = null) {
  try {
    const result = await getLogsFromFile(filename, {
      level,
      limit: Number.MAX_SAFE_INTEGER,
      offset: 0,
    });
    return result.total;
  } catch (error) {
    logger.error({ err: error }, "Error getting log count");
    return 0;
  }
}

export default {
  getLevelLabel,
  getLevelNumber,
  getLogFiles,
  getLogsFromFile,
  getLogFilePath,
  deleteLogFile,
  getLogCount,
};
