/**
 * File Parser Service
 *
 * Parses CSV and Excel files for contact import
 */

import fs from "node:fs";
import path from "node:path";
import { fileTypeFromFile } from "file-type";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { readSpreadsheetRows } from "./spreadsheet.js";
import { parsePhoneNumber } from "./validation.js";

const logger = createLogger("file-parser");

/**
 * The directory an import is allowed to read from — `config.uploadsDir`, the
 * same value multer writes to.
 *
 * It used to be recomputed here from `import.meta.url`, which is the same
 * answer only as long as nothing moves the uploads directory. Once `DATA_ROOT`
 * could, the guard and the writer pointed at two different places and every
 * spreadsheet import failed as a "path traversal attempt" — the file was
 * exactly where the app had just put it. One source of truth, so the check
 * cannot disagree with the thing it is checking.
 */
const UPLOADS_DIR = config.uploadsDir;

/**
 * Supported file extensions
 */
export const SUPPORTED_EXTENSIONS = [".csv", ".xlsx"];

/**
 * Allowed MIME types for uploaded files
 */
export const ALLOWED_MIME_TYPES = [
  "text/csv",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/csv",
  "text/plain", // Some systems report CSV as text/plain
];

/**
 * Check if file extension is supported
 * @param {string} filename - The filename to check
 * @returns {boolean} Whether the extension is supported
 */
export function isSupportedFile(filename) {
  const ext = path.extname(filename).toLowerCase();
  return SUPPORTED_EXTENSIONS.includes(ext);
}

/**
 * Validate file path to prevent path traversal attacks
 * @param {string} filePath - Path to validate
 * @returns {boolean} Whether the path is safe
 */
export function validateFilePath(filePath) {
  try {
    return resolveUploadPath(filePath) !== null;
  } catch (error) {
    logger.error({ err: error }, `Error validating file path ${filePath}`);
    return false;
  }
}

/**
 * Absolute path of a file inside the uploads directory, or null.
 *
 * The `path.relative` / `startsWith("..")` check has to sit in the function
 * that then opens the file. A boolean from this helper does not make the
 * caller's original string safe to pass to `fs`.
 *
 * @param {string} filePath
 * @returns {string|null}
 */
function resolveUploadPath(filePath) {
  if (typeof filePath !== "string" || filePath.includes("\0")) return null;
  const absolutePath = path.resolve(filePath);
  const relative = path.relative(UPLOADS_DIR, absolutePath);
  if (
    relative === "" ||
    relative.startsWith("..") ||
    path.isAbsolute(relative)
  ) {
    logger.error(
      `Path traversal attempt detected: ${filePath} resolves to ${absolutePath}`,
    );
    return null;
  }
  return absolutePath;
}

/**
 * Validate file MIME type
 * @param {string} filePath - Path to the file
 * @returns {Promise<boolean>} Whether the MIME type is valid
 */
export async function validateMimeType(filePath) {
  try {
    if (typeof filePath !== "string" || filePath.includes("\0")) return false;
    const absolutePath = path.resolve(filePath);
    const relative = path.relative(UPLOADS_DIR, absolutePath);
    if (
      relative === "" ||
      relative.startsWith("..") ||
      path.isAbsolute(relative)
    ) {
      return false;
    }

    const ext = path.extname(absolutePath).toLowerCase();
    const fileType = await fileTypeFromFile(absolutePath);

    // If file-type can't detect it (common with CSV and old Excel files)
    if (!fileType) {
      // For CSV files, validate content
      if (ext === ".csv") {
        let file;
        try {
          file = await fs.promises.open(absolutePath, "r");
          const buffer = Buffer.alloc(2000);
          const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
          const sample = buffer.toString("utf8", 0, bytesRead);

          // Check if it looks like CSV (printable text with delimiters)
          const isTextLike = /^[\x20-\x7E\r\n\t,;"']+$/.test(sample);
          if (isTextLike && (sample.includes(",") || sample.includes(";"))) {
            logger.info(`File validated as CSV: ${path.basename(filePath)}`);
            return true;
          }
        } catch (e) {
          logger.error({ err: e }, "Error reading CSV file");
          return false;
        } finally {
          await file?.close();
        }
      }

      if (ext === ".xlsx") {
        try {
          await readSpreadsheetRows(absolutePath);
          logger.info(`File validated as Excel: ${path.basename(filePath)}`);
          return true;
        } catch (e) {
          logger.warn(`File failed Excel validation: ${e.message}`);
          return false;
        }
      }

      logger.warn(
        `Could not validate file type for: ${path.basename(filePath)}`,
      );
      return false;
    }

    // If MIME type is detected, check if it's allowed
    const isAllowed = ALLOWED_MIME_TYPES.includes(fileType.mime);

    if (!isAllowed) {
      logger.warn(
        `Invalid MIME type detected: ${fileType.mime} for file ${path.basename(
          filePath,
        )}`,
      );
      return false;
    }

    logger.info(
      `File MIME type validated: ${fileType.mime} for ${path.basename(
        filePath,
      )}`,
    );
    return true;
  } catch (error) {
    logger.error({ err: error }, `Error validating MIME type for ${filePath}`);
    return false;
  }
}

/**
 * Parse a file and return rows as JSON
 * @param {string} filePath - Path to the file
 * @returns {Object[]} Array of row objects
 */
export async function parseFile(filePath) {
  if (typeof filePath !== "string" || filePath.includes("\0")) {
    throw new Error("Invalid file path");
  }
  const absolutePath = path.resolve(filePath);
  const relative = path.relative(UPLOADS_DIR, absolutePath);
  if (
    relative === "" ||
    relative.startsWith("..") ||
    path.isAbsolute(relative)
  ) {
    throw new Error("Invalid file path");
  }

  if (!fs.existsSync(absolutePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const ext = path.extname(absolutePath).toLowerCase();

  if (!SUPPORTED_EXTENSIONS.includes(ext)) {
    throw new Error(`Unsupported file type: ${ext}`);
  }

  // Validate MIME type before parsing
  const isValidMime = await validateMimeType(absolutePath);
  if (!isValidMime) {
    throw new Error(
      "Invalid file type. File does not match expected format for CSV/Excel files.",
    );
  }

  try {
    const rows = await readSpreadsheetRows(absolutePath);

    logger.info(`Parsed ${rows.length} rows from ${path.basename(filePath)}`);
    return rows;
  } catch (error) {
    logger.error({ err: error }, `Failed to parse file ${filePath}`);
    throw new Error(`Failed to parse file: ${error.message}`);
  }
}

/**
 * Normalize row keys to lowercase and trimmed
 * @param {Object} row - A single row object
 * @returns {Object} Row with normalized keys
 */
export function normalizeRowKeys(row) {
  const normalized = {};
  for (const key of Object.keys(row)) {
    normalized[key.toLowerCase().trim()] = row[key];
  }
  return normalized;
}

/**
 * Extract contact data from a row
 * @param {Object} row - A normalized row object
 * @param {string} defaultRegion - Default region code for phone parsing
 * @returns {Object} Extracted contact data with validation status
 */
export function extractContactFromRow(row, defaultRegion = "EG") {
  const normalized = normalizeRowKeys(row);

  // Try to get name from various possible column names
  const name =
    normalized.name ||
    normalized["full name"] ||
    normalized.fullname ||
    normalized["contact name"] ||
    normalized.اسم ||
    normalized.الاسم;

  // Try to get phone from various possible column names
  const phone =
    normalized.phone ||
    normalized["phone number"] ||
    normalized.mobile ||
    normalized.tel ||
    normalized.telephone ||
    normalized["رقم الهاتف"] ||
    normalized.الهاتف ||
    normalized.الجوال;

  // Get optional notes
  const notes =
    normalized.notes ||
    normalized.note ||
    normalized.comments ||
    normalized.ملاحظات ||
    "";

  if (!name || !phone) {
    return {
      valid: false,
      reason: "Missing required fields (name or phone)",
    };
  }

  // Clean and validate phone number using google-libphonenumber
  const rawPhone = String(phone).replace(/[^\d+]/g, "");
  const parsed = parsePhoneNumber(rawPhone, defaultRegion);

  if (!parsed.valid) {
    return {
      valid: false,
      reason: parsed.reason || "Invalid phone number",
      name: String(name).trim(),
      phone_number: rawPhone,
    };
  }

  // Use E164 format (without +) for storage
  const formattedPhone = parsed.e164.replace("+", "");

  return {
    valid: true,
    name: String(name).trim(),
    phone_number: formattedPhone,
    notes: String(notes).trim(),
  };
}

/**
 * Parse a contacts file and extract all valid contacts
 * @param {string} filePath - Path to the file
 * @param {string} defaultRegion - Default region code for phone parsing
 * @returns {Object} Result with contacts and errors
 */
export async function parseContactsFile(filePath, defaultRegion = "EG") {
  const rows = await parseFile(filePath);

  const result = {
    contacts: [],
    errors: [],
    totalRows: rows.length,
  };

  rows.forEach((row, index) => {
    const contact = extractContactFromRow(row, defaultRegion);

    if (contact.valid) {
      result.contacts.push({
        name: contact.name,
        phone_number: contact.phone_number,
        notes: contact.notes,
      });
    } else {
      result.errors.push({
        row: index + 2, // +2 for header row and 0-indexing
        reason: contact.reason,
        name: contact.name || null,
        phone: contact.phone_number || null,
        data: row,
      });
    }
  });

  logger.info(
    `Extracted ${result.contacts.length} valid contacts, ${result.errors.length} errors`,
  );

  return result;
}

/**
 * Delete a file safely
 * @param {string} filePath - Path to the file to delete
 */
export function deleteFile(filePath) {
  try {
    if (typeof filePath !== "string" || filePath.includes("\0")) return;
    const absolutePath = path.resolve(filePath);
    const relative = path.relative(UPLOADS_DIR, absolutePath);
    if (
      relative === "" ||
      relative.startsWith("..") ||
      path.isAbsolute(relative)
    ) {
      return;
    }
    if (fs.existsSync(absolutePath)) {
      fs.unlinkSync(absolutePath);
      logger.info(`Deleted file: ${path.basename(absolutePath)}`);
    }
  } catch (error) {
    logger.warn(`Failed to delete file ${filePath}:`, error.message);
  }
}

export default {
  SUPPORTED_EXTENSIONS,
  ALLOWED_MIME_TYPES,
  isSupportedFile,
  validateFilePath,
  validateMimeType,
  parseFile,
  normalizeRowKeys,
  extractContactFromRow,
  parseContactsFile,
  deleteFile,
};
