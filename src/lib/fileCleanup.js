/**
 * File Cleanup Utility
 *
 * Safely deletes uploaded files after processing
 */

import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { createLogger } from "./logger.js";

const logger = createLogger("file-cleanup");

/**
 * Safely delete a file
 * @param {string} filePath - Path to the file to delete
 * @returns {boolean} - True if deleted successfully, false otherwise
 */
export function cleanupFile(filePath) {
  if (typeof filePath !== "string" || !filePath || filePath.includes("\0")) {
    return false;
  }
  const absolutePath = path.resolve(filePath);
  const relative = path.relative(config.uploadsDir, absolutePath);
  if (
    relative === "" ||
    relative.startsWith("..") ||
    path.isAbsolute(relative)
  ) {
    return false;
  }

  try {
    if (fs.existsSync(absolutePath)) {
      fs.unlinkSync(absolutePath);
      logger.debug({ filePath: absolutePath }, "File cleaned up successfully");
      return true;
    }
    return false;
  } catch (error) {
    logger.warn(
      { err: error, filePath: absolutePath },
      "Failed to cleanup file",
    );
    return false;
  }
}

/**
 * Cleanup multiple files
 * @param {string[]} filePaths - Array of file paths to delete
 * @returns {number} - Number of files successfully deleted
 */
export function cleanupFiles(filePaths) {
  if (!Array.isArray(filePaths)) return 0;

  let count = 0;
  for (const filePath of filePaths) {
    if (cleanupFile(filePath)) count++;
  }
  return count;
}

export default { cleanupFile, cleanupFiles };
