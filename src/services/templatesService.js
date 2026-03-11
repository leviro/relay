/**
 * Templates Service (MongoDB-backed)
 * Handles variable substitution, Excel bulk parsing, CRUD
 */

import { Template } from "../models/Template.js";
import { createLogger } from "../lib/logger.js";
import xlsx from "xlsx";
import path from "path";
import fs from "fs";

const logger = createLogger("templates-service");

/**
 * Get all templates
 */
export async function getTemplates() {
  return Template.find().sort({ createdAt: -1 }).lean();
}

/**
 * Get a template by ID
 */
export async function getTemplateById(id) {
  return Template.findById(id).lean();
}

/**
 * Create a new template
 */
export async function createTemplate({
  name,
  description,
  messageType,
  text,
  caption,
  mediaPath,
  variables,
  category,
  createdBy,
}) {
  // Auto-extract variables from text
  const extracted = Template.extractVariables(text);
  const variableDefs = extracted.map((v) => {
    const existing = variables?.find((ev) => ev.name === v);
    return existing || { name: v, label: v, defaultValue: "" };
  });

  return Template.create({
    name,
    description,
    messageType: messageType || "text",
    text,
    caption,
    mediaPath,
    variables: variableDefs,
    category: category || "general",
    createdBy: createdBy || "admin",
  });
}

/**
 * Update a template
 */
export async function updateTemplate(id, updates) {
  if (updates.text) {
    const extracted = Template.extractVariables(updates.text);
    const variableDefs = extracted.map((v) => {
      const existing = updates.variables?.find((ev) => ev.name === v);
      return existing || { name: v, label: v, defaultValue: "" };
    });
    updates.variables = variableDefs;
  }
  return Template.findByIdAndUpdate(id, updates, { new: true, lean: true });
}

/**
 * Delete a template
 */
export async function deleteTemplate(id) {
  return Template.findByIdAndDelete(id);
}

/**
 * Apply variable substitution to template text
 * @param {string} templateText - Text with {{variable}} placeholders
 * @param {object} data - Key-value replacements
 */
export function applyVariables(templateText, data = {}) {
  let result = templateText || "";
  for (const [key, value] of Object.entries(data)) {
    result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, "g"), value ?? "");
  }
  // Clear any unreplaced placeholders
  return result.replace(/\{\{[^}]+\}\}/g, "");
}

/**
 * Parse an Excel file → array of row objects
 * @param {string} filePath - Path to the uploaded .xlsx / .csv file
 * @param {string[]} expectedVariables - Expected column names to validate
 * @returns {{ rows: object[], headers: string[], errors: string[] }}
 */
export function parseExcelFile(filePath, expectedVariables = []) {
  const workbook = xlsx.readFile(filePath);
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = xlsx.utils.sheet_to_json(sheet, { defval: "" });
  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];

  const errors = [];
  for (const v of expectedVariables) {
    if (
      !headers.includes(v) &&
      !headers.map((h) => h.toLowerCase()).includes(v.toLowerCase())
    ) {
      errors.push(`Missing column: "${v}"`);
    }
  }

  // Normalize header keys (lowercase + trim)
  const normalized = rows.map((row) => {
    const norm = {};
    for (const [k, v] of Object.entries(row)) {
      norm[k.trim()] = String(v);
    }
    return norm;
  });

  logger.info(
    `Parsed Excel: ${normalized.length} rows, ${headers.length} columns`,
  );
  return { rows: normalized, headers, errors };
}

/**
 * Build a bulk job list from a template + Excel rows + recipients
 * recipient column looked up by 'phone', 'phone_number', 'jid', or 'number'
 */
export function buildBulkJobsFromExcel({
  templateText,
  caption,
  rows,
  delayMinMs = 3000,
  delayMaxMs = 8000,
}) {
  const phoneKeys = ["phone", "phone_number", "jid", "number", "mobile"];

  return rows
    .map((row, i) => {
      const phoneKey = phoneKeys.find((k) =>
        Object.keys(row).some((rk) => rk.toLowerCase() === k),
      );
      const phone = phoneKey
        ? row[Object.keys(row).find((rk) => rk.toLowerCase() === phoneKey)]
        : null;

      const personalizedText = applyVariables(templateText, row);
      const personalizedCaption = caption ? applyVariables(caption, row) : "";
      const delayMs =
        Math.floor(Math.random() * (delayMaxMs - delayMinMs + 1)) + delayMinMs;

      return {
        jid: phone,
        text: personalizedText,
        caption: personalizedCaption,
        delayMs,
        rowIndex: i,
        row,
      };
    })
    .filter((j) => j.jid);
}
