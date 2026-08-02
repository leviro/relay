/**
 * Campaign Controller
 * Handles campaign CRUD, queuing, and working hours validation
 */

import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { config } from "../lib/config.js";
import { cleanupFiles } from "../lib/fileCleanup.js";
import { createLogger } from "../lib/logger.js";
import {
  sendError,
  sendSuccess,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { getSettings } from "../models/Settings.js";
import {
  createCampaign,
  deleteCampaign,
  getCampaignById,
  getCampaigns,
  queueCampaign,
} from "../services/campaign.js";
import * as contactsService from "../services/contacts.js";
import { getContacts, getGroups } from "../services/waDirectory.js";
import { checkWorkingHours } from "../services/workingHours.js";

const logger = createLogger("campaign-controller");

// Multer for campaign media
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = config.uploadsDir;
    if (!fs.existsSync(dir))
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    cb(null, dir);
  },
  filename: (_req, file, cb) =>
    cb(null, `${uuidv4()}${path.extname(file.originalname)}`),
});
export const uploadCampaign = multer({
  storage,
  limits: { fileSize: config.upload.maxFileSize },
});

/**
 * GET /campaign — List all campaigns
 */
export async function showCampaigns(req, res) {
  try {
    const { page = 1, status } = req.query;
    const { campaigns, total, pages } = await getCampaigns({
      page: parseInt(page, 10),
      status,
    });
    const settings = await getSettings();

    // Get WA groups/contacts for campaign creation modal (safe fallback)
    let waGroups = [],
      waContacts = [];
    try {
      waGroups = (await getGroups()) || [];
      waContacts = (await getContacts()) || [];
    } catch {
      /* WA not connected yet */
    }

    res.json({
      success: true,
      data: {
        user: req.user,
        campaigns,
        total,
        pages,
        currentPage: parseInt(page, 10),
        currentStatus: status || "all",
        settings,
        waGroups,
        waContacts,
      },
    });
  } catch (err) {
    logger.error({ err }, "showCampaigns error");
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * GET /campaign/new — New campaign form data
 */
export async function showNewCampaign(req, res) {
  try {
    const contacts = await getContacts();
    const groups = await getGroups();
    const localContacts = await contactsService.getContacts();
    const localGroups = await contactsService.getGroups();
    const settings = await getSettings();

    res.json({
      success: true,
      data: {
        user: req.user,
        contacts,
        groups,
        localContacts,
        localGroups,
        settings,
      },
    });
  } catch (err) {
    logger.error({ err }, "showNewCampaign error");
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /campaign — Create a new campaign (draft)
 */
export async function handleCreateCampaign(req, res) {
  const mediaPaths = (req.files || []).map((file) => file.path);
  let persisted = false;
  try {
    const {
      name,
      description,
      messageType = "text",
      text,
      caption,
      ptt,
      delayMinSeconds = 3,
      delayMaxSeconds = 8,
      scheduledStartTime,
      recipientJids, // JSON string array from multipart
    } = req.body;

    if (!name) {
      cleanupFiles(mediaPaths);
      return sendValidationError(res, ["Campaign name is required"]);
    }
    if (messageType === "text" && !String(text || "").trim()) {
      cleanupFiles(mediaPaths);
      return sendValidationError(res, ["Campaign message is required"]);
    }

    // Parse recipients
    let recipients = [];
    try {
      recipients = JSON.parse(recipientJids || "[]");
    } catch {
      cleanupFiles(mediaPaths);
      return sendValidationError(res, ["Invalid recipients format"]);
    }
    if (recipients.length === 0) {
      cleanupFiles(mediaPaths);
      return sendValidationError(res, ["At least one recipient is required"]);
    }

    const campaign = await createCampaign({
      name,
      description,
      messageType,
      text,
      caption,
      mediaPaths,
      ptt: ptt === "true" || ptt === true,
      delayMinSeconds: parseInt(delayMinSeconds, 10),
      delayMaxSeconds: parseInt(delayMaxSeconds, 10),
      scheduledStartTime: scheduledStartTime || null,
      recipientJids: recipients,
      createdBy: req.user?.username || "admin",
    });
    persisted = true;

    return sendSuccess(
      res,
      { campaignId: campaign._id.toString() },
      "Campaign created",
    );
  } catch (err) {
    if (!persisted) cleanupFiles(mediaPaths);
    logger.error({ err }, "handleCreateCampaign error");
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /campaign/:id/queue — Queue a campaign with working hours check
 */
export async function handleQueueCampaign(req, res) {
  try {
    const { id } = req.params;
    const { bypassWorkingHours = false, adjustToWorkingHours = false } =
      req.body;
    const bypass = bypassWorkingHours === true || bypassWorkingHours === "true";
    const adjust =
      adjustToWorkingHours === true || adjustToWorkingHours === "true";

    // Working hours validation
    const campaign = await getCampaignById(id);
    if (!campaign) return sendError(res, "Campaign not found", 404);

    const startTime = campaign.scheduledStartTime || new Date();
    const {
      within,
      nextSlot,
      settings: whSettings,
    } = await checkWorkingHours(startTime);

    // If not within working hours and not bypassed, return warning
    if (whSettings?.enabled && !within && !bypass && !adjust) {
      return res.status(200).json({
        success: false,
        warning: true,
        code: "OUTSIDE_WORKING_HOURS",
        message:
          `This campaign starts outside working hours (${whSettings.startHour}:00 – ${whSettings.endHour}:00). ` +
          `Next available slot: ${nextSlot?.toLocaleString() || "unknown"}.`,
        nextSlot: nextSlot?.toISOString(),
        options: ["adjust", "bypass"],
      });
    }

    const queued = await queueCampaign(id, { bypassWorkingHours: bypass });
    return sendSuccess(
      res,
      {
        campaignId: queued._id.toString(),
        status: queued.status,
        totalJobs: queued.totalRecipients,
      },
      "Campaign queued successfully",
    );
  } catch (err) {
    logger.error({ err }, "handleQueueCampaign error");
    return sendError(res, err.message, 500);
  }
}

/**
 * GET /campaign/:id — Campaign detail (with recipients for progress)
 */
export async function showCampaign(req, res) {
  try {
    const campaign = await getCampaignById(req.params.id);
    if (!campaign) return sendError(res, "Campaign not found", 404);

    res.json({ success: true, data: { user: req.user, campaign } });
  } catch (err) {
    logger.error({ err }, "showCampaign error");
    return sendError(res, err.message, 500);
  }
}

/**
 * DELETE /campaign/:id — Delete a campaign
 */
export async function handleDeleteCampaign(req, res) {
  try {
    await deleteCampaign(req.params.id);
    return sendSuccess(res, null, "Campaign deleted");
  } catch (err) {
    logger.error({ err }, "handleDeleteCampaign error");
    return sendError(
      res,
      err.message,
      err.message.includes("not found") ? 404 : 400,
    );
  }
}

/**
 * GET /api/v1/working-hours — Working hours settings for frontend pre-validation
 */
export async function getWorkingHoursSettings(_req, res) {
  try {
    const settings = await getSettings();
    return sendSuccess(res, { workingHours: settings.workingHours });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}
