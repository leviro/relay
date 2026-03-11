/**
 * Templates Controller (MongoDB-backed)
 * Handles CRUD, variable extraction, and Excel bulk send
 */

import multer from "multer";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import fs from "fs";
import {
  getTemplates,
  getTemplateById,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  parseExcelFile,
  buildBulkJobsFromExcel,
  applyVariables,
} from "../services/templatesService.js";
import { Campaign } from "../models/Campaign.js";
import { queueCampaign } from "../services/campaign.js";
import { createLogger } from "../lib/logger.js";
import {
  sendSuccess,
  sendError,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { normalizeJid } from "../services/whatsapp.js";
import { config } from "../lib/config.js";

const logger = createLogger("templates-controller-mongo");

// Multer for Excel/media uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = config.uploadsDir;
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) =>
    cb(null, `${uuidv4()}${path.extname(file.originalname)}`),
});
export const uploadTemplateFiles = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
});

/**
 * GET /templates
 */
export async function showTemplates(req, res) {
  try {
    const templates = await getTemplates();
    res.render("dashboard/templates_v2", {
      title: "Templates — WhatsApp Scheduler",
      layout: "layouts/layout",
      user: req.user,
      templates,
    });
  } catch (err) {
    logger.error({ err }, "showTemplates error");
    res.render("dashboard/templates_v2", {
      title: "Templates",
      layout: "layouts/layout",
      user: req.user,
      templates: [],
      error: err.message,
    });
  }
}

/**
 * POST /api/templates
 */
export async function handleCreateTemplate(req, res) {
  try {
    const { name, description, messageType, text, caption, category } =
      req.body;
    if (!name) return sendValidationError(res, ["Template name is required"]);
    const mediaPath = req.file?.path || null;
    const tpl = await createTemplate({
      name,
      description,
      messageType,
      text,
      caption,
      mediaPath,
      category,
      createdBy: req.user?.username,
    });
    return sendSuccess(res, { template: tpl }, "Template created");
  } catch (err) {
    logger.error({ err }, "handleCreateTemplate");
    return sendError(res, err.message, err.code === 11000 ? 409 : 500);
  }
}

/**
 * PUT /api/templates/:id
 */
export async function handleUpdateTemplate(req, res) {
  try {
    const updated = await updateTemplate(req.params.id, req.body);
    if (!updated) return sendError(res, "Template not found", 404);
    return sendSuccess(res, { template: updated }, "Template updated");
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * DELETE /api/templates/:id
 */
export async function handleDeleteTemplate(req, res) {
  try {
    const tpl = await deleteTemplate(req.params.id);
    if (!tpl) return sendError(res, "Template not found", 404);
    return sendSuccess(res, null, "Template deleted");
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/templates/:id/preview
 * Preview a template with provided variable values
 */
export async function handlePreviewTemplate(req, res) {
  try {
    const tpl = await getTemplateById(req.params.id);
    if (!tpl) return sendError(res, "Template not found", 404);
    const previewText = applyVariables(tpl.text, req.body.variables || {});
    return sendSuccess(res, {
      preview: previewText,
      variables: req.body.variables,
    });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/templates/:id/bulk-send
 * Upload an Excel file, personalize template per row, create a campaign
 */
export async function handleBulkSend(req, res) {
  try {
    const tpl = await getTemplateById(req.params.id);
    if (!tpl) return sendError(res, "Template not found", 404);
    if (!req.file) return sendValidationError(res, ["Excel file is required"]);

    const variableNames = tpl.variables.map((v) => v.name);
    const { rows, errors } = parseExcelFile(req.file.path, variableNames);
    if (errors.length) return sendValidationError(res, errors);
    if (rows.length === 0)
      return sendValidationError(res, ["Excel file has no data rows"]);

    const delayMin = parseInt(req.body.delayMinSeconds, 10) || 3;
    const delayMax = parseInt(req.body.delayMaxSeconds, 10) || 8;

    const jobs = buildBulkJobsFromExcel({
      templateText: tpl.text,
      caption: tpl.caption,
      rows,
      delayMinMs: delayMin * 1000,
      delayMaxMs: delayMax * 1000,
    });

    if (jobs.length === 0)
      return sendValidationError(res, [
        'No valid phone numbers found in Excel. Make sure you have a "phone" or "phone_number" column.',
      ]);

    // Create a campaign from the bulk jobs
    const { createCampaign } = await import("../services/campaign.js");
    const recipientJids = jobs
      .map((j) => ({ jid: normalizeJid(j.jid), name: j.row?.name || "" }))
      .filter((r) => r.jid);

    const campaign = await createCampaign({
      name: `Template Bulk: ${tpl.name} (${new Date().toLocaleDateString()})`,
      source: "template",
      sourceId: tpl._id.toString(),
      messageType: tpl.messageType,
      text: "", // Individual texts handled per-recipient via personalization
      mediaPaths: tpl.mediaPath ? [tpl.mediaPath] : [],
      delayMinSeconds: delayMin,
      delayMaxSeconds: delayMax,
      recipientJids,
      createdBy: req.user?.username || "admin",
    });

    // Store personalized text per-recipient in the campaign
    const { Campaign: CampaignModel } = await import("../models/Campaign.js");
    for (const [i, job] of jobs.entries()) {
      await CampaignModel.findByIdAndUpdate(campaign._id, {
        [`recipients.${i}.personalizedText`]: job.text,
      });
    }

    await queueCampaign(campaign._id, {
      bypassWorkingHours: req.body.bypassWorkingHours === "true",
    });

    // Clean up uploaded Excel file
    fs.unlink(req.file.path, () => {});

    return sendSuccess(
      res,
      {
        campaignId: campaign._id.toString(),
        totalRecipients: campaign.totalRecipients,
        redirectTo: `/campaign/${campaign._id}`,
      },
      `Bulk send started: ${campaign.totalRecipients} messages queued`,
    );
  } catch (err) {
    logger.error({ err }, "handleBulkSend");
    return sendError(res, err.message, 500);
  }
}

/**
 * GET /api/templates/:id/variables
 * Returns variable names extracted from template text
 */
export async function getTemplateVariables(req, res) {
  try {
    const tpl = await getTemplateById(req.params.id);
    if (!tpl) return sendError(res, "Template not found", 404);
    return sendSuccess(res, { variables: tpl.variables });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}
