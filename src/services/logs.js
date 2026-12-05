/**
 * Logs Service
 *
 * Data access layer for system logs - reads from log files
 */

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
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

function resolveLogFilePath(filename) {
  if (
    typeof filename !== "string" ||
    filename.length === 0 ||
    filename !== path.basename(filename) ||
    !filename.endsWith(".log")
  ) {
    throw new Error("Invalid log filename");
  }

  const logsDir = path.resolve(getLogsDir());
  const filePath = path.resolve(logsDir, filename);
  const relativePath = path.relative(logsDir, filePath);
  if (
    relativePath.startsWith("..") ||
    path.isAbsolute(relativePath) ||
    relativePath.includes(path.sep)
  ) {
    throw new Error("Invalid file path");
  }
  return filePath;
}

async function scanLogFile(filePath, levelNumber, recentLimit = 0) {
  const recent = [];
  let total = 0;
  const input = fs.createReadStream(filePath, { encoding: "utf8" });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });

  for await (const line of lines) {
    if (!line.trim()) continue;
    try {
      const logEntry = JSON.parse(line);
      if (levelNumber !== null && logEntry.level !== levelNumber) continue;
      total++;
      if (recentLimit > 0) {
        logEntry.levelLabel = getLevelLabel(logEntry.level);
        recent.push(logEntry);
        if (recent.length > recentLimit) recent.shift();
      }
    } catch {
      // A partially written final line should not make the whole log unreadable.
    }
  }

  return { total, recent };
}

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
export async function getLogFiles() {
  try {
    const logsDir = getLogsDir();
    const files = await fs.promises.readdir(logsDir);
    const logFiles = files.filter((file) => file.endsWith(".log"));

    const entries = await Promise.all(
      logFiles.map(async (file) => {
        const filePath = path.join(logsDir, file);
        const stats = await fs.promises.stat(filePath);
        return {
          name: file,
          path: filePath,
          size: stats.size,
          sizeFormatted: formatFileSize(stats.size),
          modifiedAt: stats.mtime,
          modifiedAtFormatted: stats.mtime.toLocaleString(),
        };
      }),
    );
    return entries.sort((a, b) => b.modifiedAt - a.modifiedAt);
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
  return `${parseFloat((bytes / k ** i).toFixed(2))} ${sizes[i]}`;
}

/**
 * Get logs from a specific file with filtering and pagination
 * Reads file in reverse order (newest first)
 */
export async function getLogsFromFile(
  filename,
  { level = null, limit = 100, offset = 0 } = {},
) {
  try {
    const filePath = resolveLogFilePath(filename);

    try {
      await fs.promises.access(filePath);
    } catch {
      return { logs: [], total: 0, hasMore: false };
    }

    const levelNumber = level ? getLevelNumber(level) : null;
    const safeOffset = Math.max(0, Number(offset) || 0);
    const safeLimit = Math.max(0, Number(limit) || 0);
    const { recent, total } = await scanLogFile(
      filePath,
      levelNumber,
      safeOffset + safeLimit,
    );
    const paginatedLogs = recent
      .reverse()
      .slice(safeOffset, safeOffset + safeLimit);

    return {
      logs: paginatedLogs,
      total,
      hasMore: safeOffset + safeLimit < total,
    };
  } catch (error) {
    logger.error({ err: error }, "Error reading log file");
    return { logs: [], total: 0, hasMore: false };
  }
}

/**
 * Get log file path for download.
 *
 * Validation runs synchronously so invalid filenames fail immediately; the
 * existence check uses non-blocking `fs.promises.access`.
 */
export function getLogFilePath(filename) {
  const filePath = resolveLogFilePath(filename);
  return fs.promises.access(filePath).then(
    () => filePath,
    () => null,
  );
}

/**
 * Delete a log file
 */
export async function deleteLogFile(filename) {
  try {
    const filePath = resolveLogFilePath(filename);

    // Prevent deleting .gitkeep
    if (filename === ".gitkeep") {
      throw new Error("Cannot delete .gitkeep");
    }

    try {
      await fs.promises.unlink(filePath);
    } catch (err) {
      if (err?.code === "ENOENT") return false;
      throw err;
    }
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
    const filePath = resolveLogFilePath(filename);
    try {
      await fs.promises.access(filePath);
    } catch {
      return 0;
    }
    const levelNumber = level ? getLevelNumber(level) : null;
    const result = await scanLogFile(filePath, levelNumber);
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
