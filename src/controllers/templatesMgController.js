/**
 * Templates Controller (MongoDB-backed)
 * Handles CRUD, variable extraction, and Excel bulk send
 */

import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { config } from "../lib/config.js";
import { cleanupFile } from "../lib/fileCleanup.js";
import { normalizeJid } from "../lib/jid.js";
import { createLogger } from "../lib/logger.js";
import {
  sendError,
  sendSuccess,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { queueCampaign } from "../services/campaign.js";
import {
  applyVariables,
  buildBulkJobsFromExcel,
  createTemplate,
  deleteTemplate,
  getTemplateById,
  getTemplates,
  parseExcelFile,
  updateTemplate,
} from "../services/templatesService.js";

const logger = createLogger("templates-controller-mongo");

// Multer for Excel/media uploads
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = config.uploadsDir;
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) =>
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
    res.json({ success: true, data: { user: req.user, templates } });
  } catch (err) {
    logger.error({ err }, "showTemplates error");
    res.status(500).json({ success: false, error: err.message });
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
    const { rows, errors } = await parseExcelFile(req.file.path, variableNames);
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
    const validJobs = jobs
      .map((job) => ({ ...job, normalizedJid: normalizeJid(job.jid) }))
      .filter((job) => job.normalizedJid);
    const recipientJids = validJobs.map((job) => ({
      jid: job.normalizedJid,
      name: job.row?.name || "",
    }));
    if (recipientJids.length === 0) {
      return sendValidationError(res, ["No valid recipient phone numbers"]);
    }

    const campaign = await createCampaign({
      name: `Template Bulk: ${tpl.name} (${new Date().toLocaleDateString()})`,
      source: "template",
      sourceId: tpl._id.toString(),
      messageType: tpl.messageType,
      text: tpl.text,
      mediaPaths: tpl.mediaPath ? [tpl.mediaPath] : [],
      delayMinSeconds: delayMin,
      delayMaxSeconds: delayMax,
      recipientJids,
      createdBy: req.user?.username || "admin",
    });

    // Store all personalized texts in one update before queueing recipients.
    const { Campaign: CampaignModel } = await import("../models/Campaign.js");
    const personalized = Object.fromEntries(
      validJobs.flatMap((job, index) => [
        [`recipients.${index}.personalizedText`, job.text],
        [`recipients.${index}.personalizedCaption`, job.caption],
      ]),
    );
    await CampaignModel.findByIdAndUpdate(campaign._id, {
      $set: personalized,
    });

    await queueCampaign(campaign._id, {
      bypassWorkingHours: req.body.bypassWorkingHours === "true",
    });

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
  } finally {
    cleanupFile(req.file?.path);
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
