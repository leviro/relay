/**
 * Templates Service (Legacy)
 *
 * The plain compose-form templates, on the SimpleTemplate model. Distinct from
 * the Template model, which supports variables.
 */

import fs from "node:fs";
import {
  SIMPLE_TEMPLATE_PROJECTION,
  toSimpleTemplateDto,
  toSimpleTemplateDtoList,
} from "../dto/index.js";
import { createLogger } from "../lib/logger.js";
import { SimpleTemplate } from "../models/SimpleTemplate.js";

const logger = createLogger("templates-service");

export async function getAllTemplates() {
  const docs = await SimpleTemplate.find({}, SIMPLE_TEMPLATE_PROJECTION)
    .sort({ createdAt: -1 })
    .lean();
  return toSimpleTemplateDtoList(docs);
}

/**
 * @param {string} id
 * @returns {Promise<object|null>} a DTO, without the server-side media path
 */
export async function getTemplate(id) {
  const doc = await SimpleTemplate.findById(
    id,
    SIMPLE_TEMPLATE_PROJECTION,
  ).lean();
  return toSimpleTemplateDto(doc);
}

/**
 * The raw document, for code that needs `mediaPath` (sending, deleting).
 *
 * @param {string} id
 * @returns {Promise<object|null>}
 */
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
  return toSimpleTemplateDto(doc.toObject());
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
  getTemplate,
  getTemplateById,
  createTemplate,
  updateTemplate,
  deleteTemplate,
};
