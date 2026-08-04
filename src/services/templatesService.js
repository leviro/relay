import {
  TEMPLATE_PROJECTION,
  toTemplateDto,
  toTemplateDtoList,
} from "../dto/index.js";
import { createLogger } from "../lib/logger.js";
import { Template } from "../models/Template.js";
import { readSpreadsheetRows } from "./spreadsheet.js";
import { diffTemplates, recordTemplateVersion } from "./templateVersions.js";

const logger = createLogger("templates-service");

/**
 * Templates for the list view.
 *
 * @param {{includeArchived?: boolean}} [options]
 * @returns {Promise<object[]>}
 */
export async function getTemplates({ includeArchived = false } = {}) {
  const filter = includeArchived ? {} : { isArchived: { $ne: true } };
  const docs = await Template.find(filter, TEMPLATE_PROJECTION)
    .sort({ createdAt: -1 })
    .lean();
  return toTemplateDtoList(docs);
}

/**
 * @param {string} id
 * @returns {Promise<object|null>} a template DTO
 */
export async function getTemplate(id) {
  const doc = await Template.findById(id, TEMPLATE_PROJECTION).lean();
  return toTemplateDto(doc);
}

/**
 * The raw document, for code that sends or edits a template rather than
 * rendering it (the DTO drops `mediaPath`).
 *
 * @param {string} id
 * @returns {Promise<object|null>}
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

  const template = await Template.create({
    name,
    description,
    messageType: messageType || "text",
    text,
    caption,
    mediaPath,
    variables: variableDefs,
    category: category || "general",
    version: 1,
    createdBy: createdBy || "admin",
    updatedBy: createdBy || "admin",
  });

  // Version 1 is recorded up front so every template has a complete history,
  // including its original content.
  await recordTemplateVersion(template.toObject(), {
    changeType: "create",
    changeSummary: "Template created",
    changedFields: ["name", "text"],
    createdBy: createdBy || "admin",
  });

  return template.toObject();
}

/** Fields an edit is allowed to change. */
const EDITABLE_FIELDS = [
  "name",
  "description",
  "messageType",
  "text",
  "caption",
  "mediaPath",
  "category",
  "variables",
];

/**
 * Update a template, snapshotting the result as a new version.
 *
 * An edit that changes nothing is a no-op: it neither bumps `version` nor adds
 * a history entry, so opening and saving the edit form doesn't pollute the log.
 *
 * @param {string} id
 * @param {object} updates partial template content
 * @param {{updatedBy?: string, changeSummary?: string}} [options]
 * @returns {Promise<{template: object, changedFields: string[], version: number}|null>}
 *   `null` when the template does not exist
 */
export async function updateTemplate(
  id,
  updates,
  { updatedBy = "admin", changeSummary = "" } = {},
) {
  const current = await Template.findById(id).lean();
  if (!current) return null;

  const patch = {};
  for (const field of EDITABLE_FIELDS) {
    if (updates[field] !== undefined) patch[field] = updates[field];
  }

  // Variables are always re-derived from the text so the declared placeholders
  // can never drift from the ones actually written in the message. Labels and
  // defaults supplied by the caller (or already stored) are preserved.
  if (patch.text !== undefined) {
    const extracted = Template.extractVariables(patch.text);
    patch.variables = extracted.map((name) => {
      const supplied = updates.variables?.find((v) => v.name === name);
      const existing = current.variables?.find((v) => v.name === name);
      return supplied || existing || { name, label: name, defaultValue: "" };
    });
  }

  const changedFields = diffTemplates(current, { ...current, ...patch });
  if (changedFields.length === 0) {
    return { template: current, changedFields: [], version: current.version };
  }

  const template = await Template.findByIdAndUpdate(
    id,
    { $set: { ...patch, updatedBy }, $inc: { version: 1 } },
    { returnDocument: "after", lean: true },
  );

  await recordTemplateVersion(template, {
    changeType: "update",
    changedFields,
    changeSummary: changeSummary || `Updated ${changedFields.join(", ")}`,
    createdBy: updatedBy,
  });

  return { template, changedFields, version: template.version };
}

/**
 * Archive a template.
 *
 * Templates are archived rather than deleted so that campaigns which reference
 * them — and their version history — keep resolving. Pass `{ hard: true }` to
 * remove the template and its history outright.
 *
 * @param {string} id
 * @param {{hard?: boolean, deletedBy?: string}} [options]
 * @returns {Promise<object|null>} the affected template, or `null` if missing
 */
export async function deleteTemplate(id, { hard = false, deletedBy } = {}) {
  if (!hard) {
    return Template.findByIdAndUpdate(
      id,
      { $set: { isArchived: true, updatedBy: deletedBy } },
      { returnDocument: "after", lean: true },
    );
  }
  const template = await Template.findByIdAndDelete(id).lean();
  if (template) {
    const { TemplateVersion } = await import("../models/TemplateVersion.js");
    await TemplateVersion.deleteMany({ templateId: id });
  }
  return template;
}

/**
 * Apply variable substitution to template text
 * @param {string} templateText - Text with {{variable}} placeholders
 * @param {object} data - Key-value replacements
 */
export function applyVariables(templateText, data = {}) {
  let result = templateText || "";
  for (const [key, value] of Object.entries(data)) {
    result = result.split(`{{${key}}}`).join(String(value ?? ""));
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
export async function parseExcelFile(filePath, expectedVariables = []) {
  const rows = await readSpreadsheetRows(filePath, { maxRows: 1000 });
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
