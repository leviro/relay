/**
 * File Cleanup Utility
 *
 * Safely deletes uploaded files after processing
 */

import fs from "node:fs";
import { createLogger } from "./logger.js";

const logger = createLogger("file-cleanup");

/**
 * Safely delete a file
 * @param {string} filePath - Path to the file to delete
 * @returns {boolean} - True if deleted successfully, false otherwise
 */
export function cleanupFile(filePath) {
  if (!filePath) return false;

  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      logger.debug({ filePath }, "File cleaned up successfully");
      return true;
    }
    return false;
  } catch (error) {
    logger.warn({ err: error, filePath }, "Failed to cleanup file");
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
