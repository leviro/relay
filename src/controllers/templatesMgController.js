/**
 * Templates Controller (MongoDB-backed)
 * Handles CRUD, versioning, variable extraction, and Excel bulk send
 */

import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { toTemplateDto } from "../dto/index.js";
import { config } from "../lib/config.js";
import { cleanupFile } from "../lib/fileCleanup.js";
import { normalizeJid } from "../lib/jid.js";
import { createLogger } from "../lib/logger.js";
import {
  sendError,
  sendSuccess,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { extensionFilter, mimeTypeFilter } from "../lib/uploadErrors.js";
import { writeAudit } from "../models/AuditLog.js";
import { queueCampaign } from "../services/campaign.js";
import { setPersonalizedBodies } from "../services/campaignRecipients.js";
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from "../services/templateCategories.js";
import {
  applyVariables,
  buildBulkJobsFromExcel,
  createTemplate,
  deleteTemplate,
  getTemplate,
  getTemplateById,
  getTemplates,
  parseExcelFile,
  updateTemplate,
} from "../services/templatesService.js";
import {
  getTemplateVersion,
  getTemplateVersions,
  restoreTemplateVersion,
} from "../services/templateVersions.js";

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
  limits: { fileSize: config.upload.maxFileSize },
  fileFilter: mimeTypeFilter(),
});

/**
 * The bulk-send import, which is a spreadsheet rather than media.
 *
 * By extension, not mime type, for the same reason the contacts import is:
 * a Windows machine with Excel installed sends `application/vnd.ms-excel`
 * for a plain `.csv`, so filtering that upload by its declared type rejects
 * exactly the file it wants.
 */
export const uploadTemplateSpreadsheet = multer({
  storage,
  limits: { fileSize: config.upload.maxFileSize },
  fileFilter: extensionFilter([".xlsx", ".xls", ".csv"]),
});

function actorOf(req) {
  return req.user?.username || "admin";
}

/**
 * GET /templates
 */
export async function showTemplates(req, res) {
  try {
    // The categories ride along: the page needs them for the filter chips and
    // the picker, and a second request for a list this small is a round trip
    // the operator waits on for nothing.
    const [templates, categories] = await Promise.all([
      getTemplates({ includeArchived: req.query.includeArchived === "true" }),
      listCategories(),
    ]);
    res.json({
      success: true,
      data: { user: req.user, templates, categories },
    });
  } catch (err) {
    logger.error({ err }, "showTemplates error");
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * GET /api/templates/categories
 */
export async function handleListCategories(_req, res) {
  try {
    return sendSuccess(res, { categories: await listCategories() });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/templates/categories
 */
export async function handleCreateCategory(req, res) {
  try {
    const { name, description, color } = req.body ?? {};
    const category = await createCategory({ name, description, color });
    await writeAudit({
      user: actorOf(req),
      category: "template",
      action: "category.create",
      result: "success",
      details: { category: category.name },
    });
    return sendSuccess(res, { category }, "Category created");
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * PUT /api/templates/categories/:id
 */
export async function handleUpdateCategory(req, res) {
  try {
    const { name, description, color } = req.body ?? {};
    const result = await updateCategory(req.params.id, {
      name,
      description,
      color,
    });
    await writeAudit({
      user: actorOf(req),
      category: "template",
      action: "category.update",
      result: "success",
      details: { category: result.category.name },
    });
    return sendSuccess(res, result, "Category updated");
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * DELETE /api/templates/categories/:id
 */
export async function handleDeleteCategory(req, res) {
  try {
    const result = await deleteCategory(req.params.id);
    await writeAudit({
      user: actorOf(req),
      category: "template",
      action: "category.delete",
      result: "success",
      details: { category: req.params.id },
    });
    return sendSuccess(res, result, "Category removed");
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * GET /api/templates/:id
 */
export async function handleGetTemplate(req, res) {
  try {
    const template = await getTemplate(req.params.id);
    if (!template) return sendError(res, "Template not found", 404);
    return sendSuccess(res, { template });
  } catch (err) {
    return sendError(res, err.message, 500);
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
      createdBy: actorOf(req),
    });
    return sendSuccess(
      res,
      { template: toTemplateDto(tpl) },
      "Template created",
    );
  } catch (err) {
    logger.error({ err }, "handleCreateTemplate");
    return sendError(res, err.message, err.code === 11000 ? 409 : 500);
  }
}

/**
 * PUT /api/templates/:id
 *
 * Edits go through the versioning service: the previous content stays
 * retrievable and any campaign pinned to an earlier version is unaffected.
 */
export async function handleUpdateTemplate(req, res) {
  try {
    const result = await updateTemplate(req.params.id, req.body, {
      updatedBy: actorOf(req),
      changeSummary: req.body.changeSummary || "",
    });
    if (!result) return sendError(res, "Template not found", 404);

    const { template, changedFields, version } = result;
    return sendSuccess(
      res,
      { template: toTemplateDto(template), changedFields, version },
      changedFields.length === 0
        ? "No changes to save"
        : `Template updated (version ${version})`,
    );
  } catch (err) {
    logger.error({ err }, "handleUpdateTemplate");
    return sendError(res, err.message, err.code === 11000 ? 409 : 500);
  }
}

/**
 * GET /api/templates/:id/versions — full edit history, newest first
 */
export async function handleGetTemplateVersions(req, res) {
  try {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const { versions, total } = await getTemplateVersions(req.params.id, {
      limit,
      offset,
    });
    return sendSuccess(res, { versions, total, limit, offset });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * GET /api/templates/:id/versions/:version — one historical snapshot
 */
export async function handleGetTemplateVersion(req, res) {
  try {
    const version = await getTemplateVersion(req.params.id, req.params.version);
    if (!version) return sendError(res, "Version not found", 404);
    return sendSuccess(res, { version });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/templates/:id/versions/:version/restore
 *
 * Restores old content as a *new* version rather than rewinding history, so
 * the intervening edits stay auditable.
 */
export async function handleRestoreTemplateVersion(req, res) {
  try {
    const { template, version } = await restoreTemplateVersion(
      req.params.id,
      req.params.version,
      { restoredBy: actorOf(req) },
    );
    return sendSuccess(
      res,
      { template: toTemplateDto(template), version },
      `Restored version ${req.params.version} as version ${template.version}`,
    );
  } catch (err) {
    const status = /not found/i.test(err.message) ? 404 : 500;
    return sendError(res, err.message, status);
  }
}

/**
 * DELETE /api/templates/:id
 *
 * Archives by default. `?hard=true` removes the template and its history —
 * only safe once no campaign references it.
 */
export async function handleDeleteTemplate(req, res) {
  try {
    const hard = req.query.hard === "true";
    const tpl = await deleteTemplate(req.params.id, {
      hard,
      deletedBy: actorOf(req),
    });
    if (!tpl) return sendError(res, "Template not found", 404);

    await writeAudit({
      user: actorOf(req),
      action: hard ? "template.delete" : "template.archive",
      category: "template",
      details: { templateId: req.params.id, templateName: tpl.name },
    });

    return sendSuccess(
      res,
      null,
      hard ? "Template deleted permanently" : "Template archived",
    );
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
      version: tpl.version,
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
      // A locale-independent day stamp — `toLocaleDateString()` made the same
      // campaign name unreproducible across server locales.
      name: `Template Bulk: ${tpl.name} (${new Date().toISOString().slice(0, 10)})`,
      source: "template",
      sourceId: tpl._id.toString(),
      // Pinning the version means a later edit to this template cannot change
      // what this campaign sends.
      templateId: tpl._id,
      templateVersion: tpl.version,
      messageType: tpl.messageType,
      text: tpl.text,
      mediaPaths: tpl.mediaPath ? [tpl.mediaPath] : [],
      delayMinSeconds: delayMin,
      delayMaxSeconds: delayMax,
      recipientJids,
      createdBy: actorOf(req),
    });

    // Each recipient's own rendering, written to its own row in chunks. This
    // used to be one `$set` naming every `recipients.<n>.personalizedText` on
    // the campaign document — an update whose *size grew with the campaign*,
    // on the document that already held every recipient.
    await setPersonalizedBodies(
      campaign._id,
      validJobs.map((job, index) => ({
        index,
        text: job.text,
        caption: job.caption,
      })),
    );
    // A personalized campaign cannot take a bulk edit; the flag is what the
    // detail page reads to say so.
    const { Campaign: CampaignModel } = await import("../models/Campaign.js");
    await CampaignModel.updateOne(
      { _id: campaign._id },
      { $set: { personalized: true } },
    );

    await queueCampaign(campaign._id, {
      bypassWorkingHours: req.body.bypassWorkingHours === "true",
    });

    return sendSuccess(
      res,
      {
        campaignId: campaign._id.toString(),
        totalRecipients: campaign.totalRecipients,
        templateVersion: tpl.version,
        redirectTo: `/campaign/${campaign._id}`,
      },
      `Bulk send started: ${campaign.totalRecipients} messages queued from template version ${tpl.version}`,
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
    const tpl = await getTemplate(req.params.id);
    if (!tpl) return sendError(res, "Template not found", 404);
    return sendSuccess(res, { variables: tpl.variables });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}
