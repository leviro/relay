/**
 * Templates Service
 *
 * Data access layer for message templates
 */

import { getDb } from "../database/index.js";
import { createLogger } from "../lib/logger.js";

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
export function createTemplate({ title, content, type = "text" }) {
  const db = getDb();
  const result = db
    .prepare(
      "INSERT INTO message_templates (title, content, type) VALUES (?, ?, ?)"
    )
    .run(title, content, type);

  return {
    id: result.lastInsertRowid,
    title,
    content,
    type,
  };
}

/**
 * Update a template
 */
export function updateTemplate(id, { title, content, type }) {
  const db = getDb();
  const result = db
    .prepare(
      "UPDATE message_templates SET title = ?, content = ?, type = ? WHERE id = ?"
    )
    .run(title, content, type, id);

  return result.changes > 0;
}

/**
 * Delete a template
 */
export function deleteTemplate(id) {
  const db = getDb();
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
