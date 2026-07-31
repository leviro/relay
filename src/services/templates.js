/**
 * Templates Service (Legacy) — MongoDB edition
 * Replaces the SQLite message_templates table with SimpleTemplate model
 */

import fs from "node:fs";
import { createLogger } from "../lib/logger.js";
import { SimpleTemplate } from "../models/SimpleTemplate.js";

const logger = createLogger("templates-service");

export async function getAllTemplates() {
  return SimpleTemplate.find().sort({ createdAt: -1 }).lean();
}

export async function getTemplateById(id) {
  return SimpleTemplate.findById(id).lean();
}

export async function createTemplate({
  title,
  content,
  type = "text",
  media_path = null,
}) {
  const doc = await SimpleTemplate.create({
    title,
    content,
    type,
    mediaPath: media_path,
  });
  return { id: doc._id.toString(), title, content, type, media_path };
}

export async function updateTemplate(id, { title, content, type, media_path }) {
  const result = await SimpleTemplate.updateOne(
    { _id: id },
    { title, content, type, mediaPath: media_path },
  );
  return result.modifiedCount > 0;
}

export async function deleteTemplate(id) {
  const template = await getTemplateById(id);
  if (template?.mediaPath) {
    try {
      if (fs.existsSync(template.mediaPath)) {
        fs.unlinkSync(template.mediaPath);
        logger.info(`Deleted template media file: ${template.mediaPath}`);
      }
    } catch (e) {
      logger.warn(
        `Failed to delete template media file: ${template.mediaPath}`,
        e,
      );
    }
  }
  const result = await SimpleTemplate.deleteOne({ _id: id });
  return result.deletedCount > 0;
}

export default {
  getAllTemplates,
  getTemplateById,
  createTemplate,
  updateTemplate,
  deleteTemplate,
};
