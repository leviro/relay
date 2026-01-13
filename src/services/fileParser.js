/**
 * File Parser Service
 *
 * Parses CSV and Excel files for contact import
 */

import xlsx from "xlsx";
import fs from "fs";
import path from "path";
import { createLogger } from "../lib/logger.js";
import { fileTypeFromFile } from "file-type";

const logger = createLogger("file-parser");

/**
 * Supported file extensions
 */
export const SUPPORTED_EXTENSIONS = [".csv", ".xlsx", ".xls"];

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
 * Validate file MIME type
 * @param {string} filePath - Path to the file
 * @returns {Promise<boolean>} Whether the MIME type is valid
 */
export async function validateMimeType(filePath) {
  try {
    const fileType = await fileTypeFromFile(filePath);

    // If file-type can't detect it, check if it's a text file (CSV)
    if (!fileType) {
      // Read first few bytes to check if it's text
      const buffer = fs.readFileSync(filePath, { encoding: "utf8", flag: "r" });
      const sample = buffer.substring(0, 1000);

      // Check if it looks like CSV (contains commas and printable characters)
      const isTextLike = /^[\x20-\x7E\r\n\t,;"']+$/.test(sample);
      if (isTextLike && (sample.includes(",") || sample.includes(";"))) {
        logger.info(`File appears to be CSV/text: ${path.basename(filePath)}`);
        return true;
      }

      logger.warn(
        `Could not determine MIME type for: ${path.basename(filePath)}`
      );
      return false;
    }

    const isAllowed = ALLOWED_MIME_TYPES.includes(fileType.mime);

    if (!isAllowed) {
      logger.warn(
        `Invalid MIME type detected: ${fileType.mime} for file ${path.basename(
          filePath
        )}`
      );
    }

    return isAllowed;
  } catch (error) {
    logger.error(`Error validating MIME type for ${filePath}:`, error);
    return false;
  }
}

/**
 * Parse a file and return rows as JSON
 * @param {string} filePath - Path to the file
 * @returns {Object[]} Array of row objects
 */
export async function parseFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const ext = path.extname(filePath).toLowerCase();

  if (!SUPPORTED_EXTENSIONS.includes(ext)) {
    throw new Error(`Unsupported file type: ${ext}`);
  }

  // Validate MIME type before parsing
  const isValidMime = await validateMimeType(filePath);
  if (!isValidMime) {
    throw new Error(
      "Invalid file type. File does not match expected format for CSV/Excel files."
    );
  }

  try {
    const workbook = xlsx.readFile(filePath);
    const sheetName = workbook.SheetNames[0];

    if (!sheetName) {
      throw new Error("No sheets found in file");
    }

    const sheet = workbook.Sheets[sheetName];
    const rows = xlsx.utils.sheet_to_json(sheet);

    logger.info(`Parsed ${rows.length} rows from ${path.basename(filePath)}`);
    return rows;
  } catch (error) {
    logger.error(`Failed to parse file ${filePath}:`, error);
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
 * @returns {Object|null} Extracted contact data or null if invalid
 */
export function extractContactFromRow(row) {
  const normalized = normalizeRowKeys(row);

  // Try to get name from various possible column names
  const name =
    normalized["name"] ||
    normalized["full name"] ||
    normalized["fullname"] ||
    normalized["contact name"] ||
    normalized["اسم"] ||
    normalized["الاسم"];

  // Try to get phone from various possible column names
  const phone =
    normalized["phone"] ||
    normalized["phone number"] ||
    normalized["mobile"] ||
    normalized["tel"] ||
    normalized["telephone"] ||
    normalized["رقم الهاتف"] ||
    normalized["الهاتف"] ||
    normalized["الجوال"];

  // Get optional notes
  const notes =
    normalized["notes"] ||
    normalized["note"] ||
    normalized["comments"] ||
    normalized["ملاحظات"] ||
    "";

  if (!name || !phone) {
    return null;
  }

  // Clean phone number - remove non-numeric except +
  const cleanedPhone = String(phone).replace(/[^\d+]/g, "");

  return {
    name: String(name).trim(),
    phone_number: cleanedPhone,
    notes: String(notes).trim(),
  };
}

/**
 * Parse a contacts file and extract all valid contacts
 * @param {string} filePath - Path to the file
 * @returns {Object} Result with contacts and errors
 */
export async function parseContactsFile(filePath) {
  const rows = await parseFile(filePath);

  const result = {
    contacts: [],
    errors: [],
    totalRows: rows.length,
  };

  rows.forEach((row, index) => {
    const contact = extractContactFromRow(row);

    if (contact) {
      if (contact.phone_number.length >= 10) {
        result.contacts.push(contact);
      } else {
        result.errors.push({
          row: index + 2, // +2 for header row and 0-indexing
          reason: "Phone number too short",
          data: row,
        });
      }
    } else {
      result.errors.push({
        row: index + 2,
        reason: "Missing required fields (name or phone)",
        data: row,
      });
    }
  });

  logger.info(
    `Extracted ${result.contacts.length} valid contacts, ${result.errors.length} errors`
  );

  return result;
}

/**
 * Delete a file safely
 * @param {string} filePath - Path to the file to delete
 */
export function deleteFile(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      logger.info(`Deleted file: ${path.basename(filePath)}`);
    }
  } catch (error) {
    logger.warn(`Failed to delete file ${filePath}:`, error.message);
  }
}

export default {
  SUPPORTED_EXTENSIONS,
  ALLOWED_MIME_TYPES,
  isSupportedFile,
  validateMimeType,
  parseFile,
  normalizeRowKeys,
  extractContactFromRow,
  parseContactsFile,
  deleteFile,
};
