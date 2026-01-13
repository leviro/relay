/**
 * File Parser Service
 *
 * Parses CSV and Excel files for contact import
 */

import xlsx from "xlsx";
import fs from "fs";
import path from "path";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("file-parser");

/**
 * Supported file extensions
 */
export const SUPPORTED_EXTENSIONS = [".csv", ".xlsx", ".xls"];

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
 * Parse a file and return rows as JSON
 * @param {string} filePath - Path to the file
 * @returns {Object[]} Array of row objects
 */
export function parseFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const ext = path.extname(filePath).toLowerCase();

  if (!SUPPORTED_EXTENSIONS.includes(ext)) {
    throw new Error(`Unsupported file type: ${ext}`);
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
export function parseContactsFile(filePath) {
  const rows = parseFile(filePath);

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
  isSupportedFile,
  parseFile,
  normalizeRowKeys,
  extractContactFromRow,
  parseContactsFile,
  deleteFile,
};
