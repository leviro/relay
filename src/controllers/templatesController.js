/**
 * Templates Controller
 *
 * Handles message templates HTTP requests
 */

import * as templatesService from "../services/templates.js";
import {
  sendSuccess,
  sendError,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { createLogger } from "../lib/logger.js";
import { z } from "zod";
import { createTemplateSchema } from "../lib/schemas.js";
import { cleanupFile } from "../lib/fileCleanup.js";

const logger = createLogger("templates-controller");

/**
 * GET /templates - Templates management page
 */
export function showTemplates(req, res) {
  const templates = templatesService.getAllTemplates();

  // If request is for JSON (api usage)
  if (req.headers.accept?.indexOf("json") > -1) {
    return sendSuccess(res, { templates });
  }

  res.render("templates/index", {
    title: "Templates - WhatsApp Scheduler",
    layout: "layouts/layout",
    user: req.user,
    templates,
  });
}

/**
 * POST /templates - Create template
 */
export function createTemplate(req, res) {
  const filePath = req.file?.path;

  try {
    const { title, content, type } = createTemplateSchema.parse(req.body);

    const template = templatesService.createTemplate({
      title,
      content,
      type,
      media_path: filePath || null,
    });

    if (
      req.xhr ||
      req.headers.accept?.indexOf("json") > -1 ||
      req.headers["content-type"]?.includes("multipart")
    ) {
      return sendSuccess(res, { id: template.id }, "Template saved", 201);
    }

    res.redirect("/templates");
  } catch (error) {
    // Clean up uploaded file on error
    if (filePath) {
      cleanupFile(filePath);
    }

    logger.error({ err: error }, "Create template error");
    if (req.xhr || req.headers.accept?.indexOf("json") > -1) {
      if (error instanceof z.ZodError) {
        return sendValidationError(
          res,
          error.errors.map((e) => e.message),
        );
      }
      return sendError(res, error, 400);
    }
    res.redirect("/templates?error=" + encodeURIComponent(error.message));
  }
}

/**
 * DELETE /templates/:id - Delete template
 */
export function deleteTemplate(req, res) {
  try {
    const deleted = templatesService.deleteTemplate(req.params.id);
    if (!deleted) {
      return sendError(res, "Template not found", 404);
    }
    return sendSuccess(res, null, "Template deleted");
  } catch (error) {
    logger.error({ err: error }, "Delete template error");
    return sendError(res, error, 500);
  }
}

export default {
  showTemplates,
  createTemplate,
  deleteTemplate,
};
