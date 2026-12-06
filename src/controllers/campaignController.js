/**
 * Campaign Controller
 * Handles campaign CRUD, queuing, and working hours validation
 */

import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { toSettingsDto, toUserDto } from "../dto/index.js";
import { config } from "../lib/config.js";
import { toIso } from "../lib/dates.js";
import { cleanupFiles } from "../lib/fileCleanup.js";
import { createLogger } from "../lib/logger.js";
import {
  sendError,
  sendSuccess,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { mimeTypeFilter } from "../lib/uploadErrors.js";
import { getSettings } from "../models/Settings.js";
import { TelegramAccount } from "../models/TelegramAccount.js";
import { getTelegramUserSession } from "../models/TelegramUserSession.js";
import {
  createCampaign,
  deleteCampaign,
  getCampaignById,
  getCampaignRecord,
  getCampaigns,
  MAX_CAMPAIGN_RECIPIENTS,
  queueCampaign,
} from "../services/campaign.js";
import * as contactsService from "../services/contacts.js";
import {
  editCampaignMessages,
  revokeCampaignMessages,
} from "../services/messageRevisions.js";
import {
  countRecipients,
  searchRecipients,
} from "../services/recipientSearch.js";
import { getTemplates } from "../services/templatesService.js";
import { checkWorkingHours } from "../services/workingHours.js";

const logger = createLogger("campaign-controller");

/**
 * The bounded list a picker renders before anything is typed.
 *
 * A directory read that fails should empty one dropdown, not take the whole
 * page down — the campaign list has to render even when WhatsApp has never
 * been connected.
 *
 * @param {string} kind
 * @returns {Promise<object[]>}
 */
async function firstPage(kind) {
  const page = await searchRecipients({ kind }).catch(() => ({ options: [] }));
  return page.options;
}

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
  // The declared type, checked here so an unacceptable file is refused before
  // it is written. What it *contains* is checked afterwards by
  // `handleUploadErrors`, because this filter only ever sees a header the
  // client wrote.
  fileFilter: mimeTypeFilter(),
});

/**
 * GET /campaign — List all campaigns
 */
export async function showCampaigns(req, res) {
  try {
    const { status } = req.query;
    const currentPage = Math.max(parseInt(req.query.page, 10) || 1, 1);

    // Independent reads. The WhatsApp/Telegram directory lookups are allowed
    // to fail or come back empty on their own (an account may not be
    // connected yet) without taking the campaign list down with them.
    const [
      { campaigns, total, pages },
      settings,
      waGroups,
      waContacts,
      waChannels,
      telegramAccount,
      telegramUserSession,
      telegramChats,
      telegramUserChats,
      templates,
      recipientCounts,
    ] = await Promise.all([
      getCampaigns({ page: currentPage, status }),
      getSettings(),
      // First pages, not directories. The recipient picker searches the server
      // as the operator types (see services/recipientSearch.js); this is only
      // what it shows before they do.
      firstPage("group"),
      firstPage("contact"),
      firstPage("channel"),
      TelegramAccount.findOne({ key: "default" })
        .lean()
        .catch(() => null),
      getTelegramUserSession().catch(() => null),
      firstPage("telegram_chat"),
      firstPage("telegram_user_chat"),
      // A campaign can be built from a template, pinned to one of its
      // versions — the picker needs the list up front.
      getTemplates().catch(() => []),
      countRecipients().catch(() => ({})),
    ]);

    res.json({
      success: true,
      data: {
        user: toUserDto(req.user),
        campaigns,
        total,
        pages,
        currentPage,
        currentStatus: status || "all",
        settings: toSettingsDto(settings),
        waGroups,
        waContacts,
        waChannels,
        telegramBotConnected: Boolean(telegramAccount?.isActive),
        telegramPersonalConnected: Boolean(telegramUserSession?.isActive),
        telegramChats,
        telegramUserChats,
        templates,
        recipientCounts,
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
    const [contacts, groups, localContacts, localGroups, settings, counts] =
      await Promise.all([
        firstPage("contact"),
        firstPage("group"),
        contactsService.getContacts({ limit: 100 }),
        contactsService.getGroups(),
        getSettings(),
        countRecipients(["contact", "group"]).catch(() => ({})),
      ]);

    res.json({
      success: true,
      data: {
        user: toUserDto(req.user),
        contacts,
        groups,
        localContacts: localContacts.contacts,
        localContactsTotal: localContacts.total,
        localGroups,
        settings: toSettingsDto(settings),
        recipientCounts: counts,
      },
    });
  } catch (err) {
    logger.error({ err }, "showNewCampaign error");
    return sendError(res, err.message, 500);
  }
}

/**
 * Accepts a JSON array or a comma-separated list, since the campaign form
 * posts multipart rather than JSON.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function parseGalleryIds(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  const raw = String(value).trim();
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(Boolean).map(String) : [];
    } catch {
      return [];
    }
  }
  return raw
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

/**
 * POST /campaign — Create a new campaign (draft)
 */
export async function handleCreateCampaign(req, res) {
  let mediaPaths = (req.files || []).map((file) => file.path);
  let persisted = false;
  try {
    const {
      name,
      description,
      platform = "whatsapp",
      telegramIdentity,
      messageType = "text",
      text,
      caption,
      ptt,
      delayMinSeconds = 3,
      delayMaxSeconds = 8,
      scheduledStartTime,
      recipientJids, // JSON string array on the multipart path
      recipients: recipientList, // already an array on the JSON path
      saveToGallery,
      galleryItemIds,
      templateId,
      templateVersion,
    } = req.body;

    // Building from a template pins the exact version snapshot, and the
    // snapshot — not the live template — supplies the content. Editing the
    // template afterwards therefore cannot change what this campaign sends.
    let templateContent = null;
    let pinnedVersion = null;
    if (typeof templateId === "string" && templateId) {
      const { Template } = await import("../models/Template.js");
      const { resolveTemplateContent } = await import(
        "../services/templateVersions.js"
      );
      const template = await Template.findById(templateId)
        .lean()
        .catch(() => null);
      if (!template) {
        cleanupFiles(mediaPaths);
        return sendValidationError(res, ["Template not found"]);
      }
      // No explicit choice means "whatever is current right now" — recorded as
      // that concrete version number, not left null, so the campaign still
      // names one exact snapshot after the next edit lands.
      pinnedVersion = templateVersion
        ? Number(templateVersion)
        : template.version;
      templateContent = await resolveTemplateContent(templateId, pinnedVersion);
      if (!templateContent) {
        cleanupFiles(mediaPaths);
        return sendValidationError(res, [
          `Version ${pinnedVersion} of that template no longer exists`,
        ]);
      }
    }

    if (platform === "telegram" && messageType === "album") {
      cleanupFiles(mediaPaths);
      return sendValidationError(res, [
        "Albums are not supported for Telegram campaigns yet — send images as separate messages",
      ]);
    }
    if (
      platform === "telegram" &&
      !["bot", "personal"].includes(telegramIdentity)
    ) {
      cleanupFiles(mediaPaths);
      return sendValidationError(res, [
        "Choose whether the campaign sends from the bot or the personal account",
      ]);
    }

    // Keep a copy before queueing — campaign media is deleted once the last
    // recipient has been processed.
    if (saveToGallery === "true" || saveToGallery === true) {
      const { addToGallery } = await import("../services/gallery.js");
      for (const file of req.files || []) {
        await addToGallery({
          filePath: file.path,
          originalName: file.originalname,
          mimeType: file.mimetype,
          uploadedBy: req.user?.username || "admin",
        }).catch((error) =>
          logger.warn(
            { err: error },
            "Could not save campaign media to gallery",
          ),
        );
      }
    }

    // Gallery picks are copied into uploads/ so the campaign owns a
    // throwaway copy and the saved original survives.
    const galleryIds = parseGalleryIds(galleryItemIds);
    if (galleryIds.length > 0) {
      const { materializeForSend } = await import("../services/gallery.js");
      mediaPaths = [...mediaPaths, ...(await materializeForSend(galleryIds))];
    }

    // A template's own content wins over whatever the form posted, so the
    // campaign is a faithful copy of the pinned snapshot.
    const effectiveMessageType = templateContent?.messageType || messageType;
    const effectiveText = templateContent ? templateContent.text : text;
    const effectiveCaption = templateContent
      ? templateContent.caption
      : caption;

    if (!name) {
      cleanupFiles(mediaPaths);
      return sendValidationError(res, ["Campaign name is required"]);
    }
    if (
      effectiveMessageType === "text" &&
      !String(effectiveText || "").trim()
    ) {
      cleanupFiles(mediaPaths);
      return sendValidationError(res, ["Campaign message is required"]);
    }

    // Recipients arrive one of two ways: as a real array when the form posts
    // JSON, and as a JSON *string* when it posts multipart (media campaigns),
    // where every field is a string. Preferring the array means the JSON path
    // never depends on a round trip through JSON.stringify/parse — which is
    // what turned a stray escaping bug into "Invalid recipients format".
    let recipients = [];
    if (Array.isArray(recipientList)) {
      recipients = recipientList;
    } else {
      try {
        recipients = JSON.parse(recipientJids || "[]");
      } catch {
        cleanupFiles(mediaPaths);
        return sendValidationError(res, ["Invalid recipients format"]);
      }
    }
    if (!Array.isArray(recipients)) {
      cleanupFiles(mediaPaths);
      return sendValidationError(res, ["Invalid recipients format"]);
    }
    if (recipients.length === 0) {
      cleanupFiles(mediaPaths);
      return sendValidationError(res, ["At least one recipient is required"]);
    }
    // The same ceiling the public API enforces. Refused here rather than
    // inside the service so the uploaded media is cleaned up with it.
    if (recipients.length > MAX_CAMPAIGN_RECIPIENTS) {
      cleanupFiles(mediaPaths);
      return sendValidationError(res, [
        `At most ${MAX_CAMPAIGN_RECIPIENTS} recipients per campaign`,
      ]);
    }

    const campaign = await createCampaign({
      name,
      description,
      platform,
      telegramIdentity: platform === "telegram" ? telegramIdentity : null,
      messageType: effectiveMessageType,
      text: effectiveText,
      caption: effectiveCaption,
      mediaPaths,
      source: templateId ? "template" : "manual",
      templateId: templateId || null,
      templateVersion: pinnedVersion,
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

    // Working hours validation. The raw record is enough here — this handler
    // never renders the campaign.
    const campaign = await getCampaignRecord(id);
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
          `Next available slot: ${toIso(nextSlot) || "unknown"}.`,
        nextSlot: toIso(nextSlot),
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
    // Recipients are paginated: a campaign can hold tens of thousands, and
    // sending them all in one response was the slowest page in the app.
    const campaign = await getCampaignById(req.params.id, {
      recipientOffset: Math.max(Number(req.query.recipientOffset) || 0, 0),
      recipientLimit: Math.min(
        Math.max(Number(req.query.recipientLimit) || 500, 1),
        2000,
      ),
    });
    if (!campaign) return sendError(res, "Campaign not found", 404);

    res.json({ success: true, data: { user: toUserDto(req.user), campaign } });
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
 * PATCH /campaign/:id/message — Rewrite every delivered message of a campaign.
 *
 * The response reports how many were queued and how many were skipped rather
 * than a bare "done": some recipients will have fallen outside WhatsApp's edit
 * window, and an operator who is not told that will believe the whole audience
 * saw the correction.
 */
export async function handleEditCampaignMessage(req, res) {
  try {
    const { text } = req.body || {};
    if (typeof text !== "string" || !text.trim()) {
      return sendValidationError(res, ["New text is required"]);
    }

    const result = await editCampaignMessages(req.params.id, text);
    return sendSuccess(res, result, "Edits queued");
  } catch (err) {
    logger.error({ err }, "handleEditCampaignMessage error");
    return sendError(
      res,
      err.message,
      err.message.includes("not found") ? 404 : 400,
    );
  }
}

/**
 * DELETE /campaign/:id/message — Recall every delivered message of a campaign
 */
export async function handleRevokeCampaignMessage(req, res) {
  try {
    const result = await revokeCampaignMessages(req.params.id);
    return sendSuccess(res, result, "Deletions queued");
  } catch (err) {
    logger.error({ err }, "handleRevokeCampaignMessage error");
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
    return sendSuccess(res, {
      workingHours: toSettingsDto(settings).workingHours,
    });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}
