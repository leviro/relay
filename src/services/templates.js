/**
 * Templates Service
 *
 * Data access layer for message templates
 */

import { getDb } from "../database/index.js";
import { createLogger } from "../lib/logger.js";
import fs from "fs";
import path from "path";

const logger = createLogger("templates-service");

/**
 * Get all templates
 */
export function getAllTemplates() {
  const db = getDb();
  return db
    .prepare("SELECT * FROM message_templates ORDER BY created_at DESC")
    .all();
}

/**
 * Get a template by ID
 */
export function getTemplateById(id) {
  const db = getDb();
  return db.prepare("SELECT * FROM message_templates WHERE id = ?").get(id);
}

/**
 * Create a new template
 */
export function createTemplate({
  title,
  content,
  type = "text",
  media_path = null,
}) {
  const db = getDb();
  const result = db
    .prepare(
      "INSERT INTO message_templates (title, content, type, media_path) VALUES (?, ?, ?, ?)",
    )
    .run(title, content, type, media_path);

  return {
    id: result.lastInsertRowid,
    title,
    content,
    type,
    media_path,
  };
}

/**
 * Update a template
 */
export function updateTemplate(id, { title, content, type, media_path }) {
  const db = getDb();
  const result = db
    .prepare(
      "UPDATE message_templates SET title = ?, content = ?, type = ?, media_path = ? WHERE id = ?",
    )
    .run(title, content, type, media_path, id);

  return result.changes > 0;
}

/**
 * Delete a template and its associated media file
 */
export function deleteTemplate(id) {
  const db = getDb();

  // First get the template to find the media path
  const template = getTemplateById(id);
  if (template && template.media_path) {
    // Delete the media file
    try {
      if (fs.existsSync(template.media_path)) {
        fs.unlinkSync(template.media_path);
        logger.info(`Deleted template media file: ${template.media_path}`);
      }
    } catch (e) {
      logger.warn(
        `Failed to delete template media file: ${template.media_path}`,
        e,
      );
    }
  }

  const result = db
    .prepare("DELETE FROM message_templates WHERE id = ?")
    .run(id);

  return result.changes > 0;
}

export default {
  getAllTemplates,
  getTemplateById,
  createTemplate,
  updateTemplate,
  deleteTemplate,
};
