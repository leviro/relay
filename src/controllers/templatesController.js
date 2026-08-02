/**
 * Templates Controller — async edition
 * All templatesService calls are now async (MongoDB)
 */

import { z } from "zod";
import { cleanupFile } from "../lib/fileCleanup.js";
import { createLogger } from "../lib/logger.js";
import {
  sendError,
  sendSuccess,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { createTemplateSchema } from "../lib/schemas.js";
import * as templatesService from "../services/templates.js";

const logger = createLogger("templates-controller");

export async function showTemplates(_req, res) {
  const templates = await templatesService.getAllTemplates();
  return sendSuccess(res, { templates });
}

export async function createTemplate(req, res) {
  const filePath = req.file?.path;
  try {
    const { title, content, type } = createTemplateSchema.parse(req.body);
    const template = await templatesService.createTemplate({
      title,
      content,
      type,
      media_path: filePath || null,
    });
    return sendSuccess(res, { id: template.id }, "Template saved", 201);
  } catch (error) {
    if (filePath) cleanupFile(filePath);
    logger.error({ err: error }, "Create template error");
    if (error instanceof z.ZodError)
      return sendValidationError(
        res,
        error.issues.map((e) => e.message),
      );
    return sendError(res, error, 400);
  }
}

export async function deleteTemplate(req, res) {
  try {
    const deleted = await templatesService.deleteTemplate(req.params.id);
    if (!deleted) return sendError(res, "Template not found", 404);
    return sendSuccess(res, null, "Template deleted");
  } catch (error) {
    logger.error({ err: error }, "Delete template error");
    return sendError(res, error, 500);
  }
}

export default { showTemplates, createTemplate, deleteTemplate };
