/**
 * Dashboard Controller
 *
 * Handles dashboard-related HTTP requests
 */

import path from "path";
import fs from "fs";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";

import { cleanupFiles } from "../lib/fileCleanup.js";

import {
  getConnectionState,
  getContacts,
  getGroups,
  getChannels,
  normalizeJid,
  isOnWhatsApp,
  deleteMessage,
} from "../services/whatsapp.js";
import {
  addJob,
  getJob,
  getJobs,
  cancelJob,
  deleteJob,
  getQueueStats,
  markStatusDeleted,
} from "../services/queue.js";
import {
  getUpcomingScheduled,
  rescheduleMessage,
  getScheduledCountByDate,
} from "../services/scheduler.js";
import * as contactsService from "../services/contacts.js";
import * as templatesService from "../services/templates.js";
import * as logsService from "../services/logs.js";
import * as validationService from "../services/validation.js";
import apiTokens from "../services/apiTokens.js";

import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import {
  sendSuccess,
  sendError,
  sendValidationError,
} from "../lib/responseHelpers.js";

const logger = createLogger("dashboard-controller");

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = config.uploadsDir;
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true, mode: 0o700 });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  },
});

export const upload = multer({
  storage,
  limits: {
    fileSize: config.upload.maxFileSize,
  },
  fileFilter: (req, file, cb) => {
    if (config.upload.allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type: ${file.mimetype}`), false);
    }
  },
});

/**
 * GET / - Dashboard home
 */
export async function showDashboard(req, res) {
  const state = getConnectionState();
  const stats = await getQueueStats();
  const upcoming = await getUpcomingScheduled(5);

  res.render("dashboard/index", {
    title: "Dashboard - WhatsApp Scheduler",
    layout: "layouts/layout",
    user: req.user,
    connectionState: state,
    stats,
    upcoming,
  });
}

/**
 * GET /session - Session management page
 */
export function showSession(req, res) {
  const state = getConnectionState();

  res.render("dashboard/session", {
    title: "Session - WhatsApp Scheduler",
    layout: "layouts/layout",
    user: req.user,
    connectionState: state,
  });
}

/**
 * GET /compose - Compose message page
 */
export async function showCompose(req, res) {
  // WhatsApp Data
  const allContacts = await getContacts();
  const allGroups = await getGroups();
  const channelsList = await getChannels();

  // Local Data from services
  const localContacts = await contactsService.getContacts();
  const contactGroups = await contactsService.getGroups();
  const templates = await templatesService.getAllTemplates();

  const state = getConnectionState();

  // Labels from MongoDB (safe fallback if MongoDB not connected)
  let labels = [];
  try {
    const { Label } = await import("../models/Label.js");
    labels = await Label.find().sort({ name: 1 }).lean();
  } catch {
    /* MongoDB not available — label dropdown will be empty */
  }

  // Filter contacts to exclude system accounts (like WhatsApp official: 0@s.whatsapp.net)
  // and those without names
  const contacts = allContacts.filter((contact) => {
    const jid = contact.jid || "";
    // Exclude system JIDs (0@s.whatsapp.net is WhatsApp official)
    if (jid === "0@s.whatsapp.net") return false;
    // Exclude contacts without a name or notify (pushName)
    if (!contact.name && !contact.notify) return false;
    return true;
  });

  // Filter groups to only those where user can send messages
  const groups = allGroups.filter((group) => group.canSend !== false);

  // Filter channels to only those where user is ADMIN or OWNER (can post)
  const channels = channelsList.filter(
    (channel) => channel.role === "ADMIN" || channel.role === "OWNER",
  );

  res.render("dashboard/compose", {
    title: "Compose Message - WhatsApp Scheduler",
    layout: "layouts/layout",
    user: req.user,
    contacts,
    groups,
    channels,
    localContacts,
    contactGroups,
    templates,
    labels,
    connectionState: state,
  });
}

/**
 * POST /compose - Send/schedule message
 */
export async function handleCompose(req, res) {
  try {
    const {
      targetType,
      target,
      customNumber,
      messageType,
      text,
      caption,
      scheduleAt,
      recurrence,
      ptt,
      delayMinSeconds = 3,
      delayMaxSeconds = 8,
      bypassWorkingHours = false,
    } = req.body;

    // ============================================================
    // AUTO-CAMPAIGN: label + local_group → always create a campaign
    // (ban risk mitigation + progress tracking + random delays)
    // ============================================================
    if (targetType === "label") {
      const { createCampaignFromLabel } =
        await import("../services/campaign.js");
      const campaign = await createCampaignFromLabel(
        target,
        {
          messageType,
          text,
          caption,
          mediaPaths: req.files ? req.files.map((f) => f.path) : [],
          ptt: ptt === "true" || ptt === true,
          delayMinSeconds: parseInt(delayMinSeconds, 10),
          delayMaxSeconds: parseInt(delayMaxSeconds, 10),
          scheduledStartTime: scheduleAt || null,
        },
        { bypassWorkingHours: bypassWorkingHours === "true" },
      );
      return sendSuccess(
        res,
        {
          type: "campaign",
          campaignId: campaign._id.toString(),
          totalRecipients: campaign.totalRecipients,
          redirectTo: `/campaign/${campaign._id}`,
        },
        `Campaign created for ${campaign.totalRecipients} label recipients`,
      );
    }

    // local_group → also auto-campaign
    if (targetType === "contact_group" && target.startsWith("lg_")) {
      const { createCampaignFromLocalGroup } =
        await import("../services/campaign.js");
      const groupId = parseInt(target.replace("lg_", ""));
      const members = await contactsService.getGroupContactPhones(groupId);
      if (members.length === 0)
        return sendError(res, "Selected group has no members", 400);
      const campaign = await createCampaignFromLocalGroup(
        groupId,
        members,
        {
          messageType,
          text,
          caption,
          mediaPaths: req.files ? req.files.map((f) => f.path) : [],
          ptt: ptt === "true" || ptt === true,
          delayMinSeconds: parseInt(delayMinSeconds, 10),
          delayMaxSeconds: parseInt(delayMaxSeconds, 10),
          scheduledStartTime: scheduleAt || null,
        },
        { bypassWorkingHours: bypassWorkingHours === "true" },
      );
      return sendSuccess(
        res,
        {
          type: "campaign",
          campaignId: campaign._id.toString(),
          totalRecipients: campaign.totalRecipients,
          redirectTo: `/campaign/${campaign._id}`,
        },
        `Campaign created for ${members.length} group members`,
      );
    }

    // ============================================================
    // SINGLE TARGET: contact, group, channel, custom, status, jid
    // ============================================================
    let jid;
    if (targetType === "custom") {
      const cleaned = target.replace(/[^\d]/g, "");
      const onWhatsApp = await isOnWhatsApp(cleaned);
      if (!onWhatsApp)
        return sendError(res, "The number is not registered on WhatsApp.", 400);
      jid = target;
    } else if (targetType === "jid") {
      jid = target;
    } else if (targetType === "status") {
      jid = "status@broadcast";
    } else {
      jid = target;
    }

    const normalizedJid = normalizeJid(jid);
    if (!normalizedJid) return sendError(res, "Invalid target", 400);

    // Album type — single BullMQ job
    if (messageType === "album") {
      const mediaPaths = req.files ? req.files.map((f) => f.path) : [];
      if (mediaPaths.length === 0)
        return sendValidationError(res, [
          "At least one image or video is required for album",
        ]);
      const { addAlbumJob } = await import("../queues/messageQueue.js");
      const delayMs = scheduleAt
        ? Math.max(0, new Date(scheduleAt).getTime() - Date.now())
        : 0;
      await addAlbumJob({
        jid: normalizedJid,
        mediaPaths,
        caption: caption || "",
        delayMs,
        source: "dashboard",
      });
      return sendSuccess(
        res,
        { type: "album", jid: normalizedJid },
        `Album (${mediaPaths.length} images) queued`,
      );
    }

    const jobs = [];
    const MULTI_FILE_DELAY_MS = 3000;
    const mediaFiles = req.files && req.files.length > 0 ? req.files : [null];

    for (let fileIndex = 0; fileIndex < mediaFiles.length; fileIndex++) {
      const file = mediaFiles[fileIndex];
      const mediaPath = file ? file.path : null;

      if (messageType === "text" && !text) {
        return sendValidationError(res, ["Text is required for text messages"]);
      }
      if (
        ["image", "video", "audio", "document"].includes(messageType) &&
        !mediaPath
      ) {
        return sendValidationError(res, ["Media file is required"]);
      }

      let jobScheduleAt = scheduleAt || null;
      if (mediaFiles.length > 1 && fileIndex > 0) {
        const baseTime = scheduleAt ? new Date(scheduleAt) : new Date();
        jobScheduleAt = new Date(
          baseTime.getTime() + fileIndex * MULTI_FILE_DELAY_MS,
        ).toISOString();
      }

      const delayMs = jobScheduleAt
        ? Math.max(0, new Date(jobScheduleAt).getTime() - Date.now())
        : 0;

      // Enqueue via BullMQ so the worker picks it up. Recurrence is not yet
      // ported to BullMQ — if set, log a warning and proceed as one-shot.
      if (fileIndex === 0 && recurrence) {
        logger.warn(
          `Recurrence "${recurrence}" requested but not supported on BullMQ — sending once`,
        );
      }

      const { addTextJob, addMediaJob } = await import(
        "../queues/messageQueue.js"
      );

      let job;
      if (messageType === "text") {
        job = await addTextJob({
          jid: normalizedJid,
          text,
          source: "dashboard",
          delayMs,
        });
      } else {
        job = await addMediaJob({
          jid: normalizedJid,
          type: messageType,
          mediaPath,
          caption: ["image", "video"].includes(messageType)
            ? caption || text
            : null,
          ptt,
          source: "dashboard",
          delayMs,
        });
      }
      jobs.push({ job_id: job.id, jid: normalizedJid, type: messageType });
    }

    if (jobs.length === 0) return sendError(res, "No valid targets found", 400);
    logger.info(
      `Dashboard: ${jobs.length} Job(s) created by ${req.user.username}`,
    );
    return sendSuccess(
      res,
      { job: jobs[0], count: jobs.length },
      scheduleAt
        ? "Message scheduled successfully"
        : "Message queued for sending",
    );
  } catch (error) {
    logger.error({ err: error }, "Compose error");
    return sendError(res, error, 500);
  }
}

/**
 * GET /compose/validate - Validate a phone number or JID
 */
export async function validateRecipient(req, res) {
  try {
    const { target, type } = req.query;

    if (!target) {
      return sendValidationError(res, ["Target is required"]);
    }

    let isValidFormat = false;
    let formatted = null;
    let reason = null;
    let onWhatsApp = false;

    if (type === "custom") {
      // Validate phone number using google-libphonenumber
      // Clean the input - remove any non-digit characters except +
      const cleaned = target.replace(/[^\d+]/g, "");
      const result = validationService.parsePhoneNumber(cleaned);

      isValidFormat = result.valid;
      if (result.valid) {
        // Format to E.164 without +
        formatted = result.e164.replace("+", "");

        // Check if on WhatsApp
        try {
          onWhatsApp = await isOnWhatsApp(formatted);
        } catch (err) {
          logger.warn({ err }, "Failed to check WhatsApp status");
          // If WhatsApp check fails, just return format validation
        }
      } else {
        reason = result.reason || "Invalid phone number format";
      }
    } else if (type === "jid") {
      // Validate JID format
      // Valid formats: number@s.whatsapp.net, groupid@g.us, id@newsletter, id@lid, etc.
      const jidPattern = /^[\w\d.-]+@[\w\d.-]+$/;
      isValidFormat = jidPattern.test(target);

      if (isValidFormat) {
        formatted = target;

        // Check if on WhatsApp (only for s.whatsapp.net JIDs)
        if (target.endsWith("@s.whatsapp.net")) {
          try {
            onWhatsApp = await isOnWhatsApp(target);
          } catch (err) {
            logger.warn({ err }, "Failed to check WhatsApp status");
          }
        } else {
          // For groups, channels, etc., assume valid
          onWhatsApp = true;
        }
      } else {
        reason = "Invalid JID format. Must be in format: id@domain";
      }
    } else {
      return sendValidationError(res, ["Invalid validation type"]);
    }

    return sendSuccess(res, {
      isValidFormat,
      isOnWhatsApp: onWhatsApp,
      formatted,
      reason,
      original: target,
    });
  } catch (error) {
    logger.error({ err: error }, "Validation error");
    return sendError(res, error, 500);
  }
}

/**
 * GET /queue - Message queue page
 */
export async function showQueue(req, res) {
  const { status, page = 1, limit = 20 } = req.query;
  const offset = (page - 1) * limit;

  const jobs = await getJobs({
    status: status || null,
    limit: parseInt(limit, 10),
    offset,
  });
  const stats = await getQueueStats();

  res.render("dashboard/queue", {
    title: "Message Queue - WhatsApp Scheduler",
    layout: "layouts/layout",
    user: req.user,
    jobs,
    stats,
    currentPage: parseInt(page, 10),
    currentStatus: status || "all",
  });
}

/**
 * POST /queue/:jobId/cancel - Cancel a job
 */
export async function handleCancelJob(req, res) {
  try {
    await cancelJob(req.params.jobId);
    return sendSuccess(res, null, "Job cancelled successfully");
  } catch (error) {
    logger.error({ err: error }, "Cancel job error");
    return sendError(res, error, 400);
  }
}

/**
 * DELETE /queue/:jobId - Delete a job
 */
export async function handleDeleteJob(req, res) {
  try {
    const deleted = await deleteJob(req.params.jobId);

    if (!deleted) {
      return sendError(res, "Job not found", 404);
    }

    return sendSuccess(res, null, "Job deleted successfully");
  } catch (error) {
    logger.error({ err: error }, "Delete job error");
    return sendError(res, error, 500);
  }
}

/**
 * POST /queue/:jobId/reschedule - Reschedule a job
 */
export async function handleRescheduleJob(req, res) {
  try {
    const { scheduleAt } = req.body;

    if (!scheduleAt) {
      return sendValidationError(res, ["Schedule time is required"]);
    }

    const job = await rescheduleMessage(req.params.jobId, scheduleAt);
    return sendSuccess(res, { job }, "Job rescheduled successfully");
  } catch (error) {
    logger.error({ err: error }, "Reschedule job error");
    return sendError(res, error, 400);
  }
}

/**
 * DELETE /queue/:jobId/status - Delete a status message from WhatsApp
 */
export async function handleDeleteStatus(req, res) {
  try {
    const job = await getJob(req.params.jobId);

    if (!job) {
      return sendError(res, "Job not found", 404);
    }

    // Check if this is a status message
    if (job.jid !== "status@broadcast") {
      return sendError(res, "This is not a status message", 400);
    }

    // Check if message key exists
    if (!job.message_key) {
      return sendError(
        res,
        "Message key not available. Cannot delete status.",
        400,
      );
    }

    // Check if within 24 hours
    const createdAt = new Date(job.created_at);
    const now = new Date();
    const hoursDiff = (now - createdAt) / (1000 * 60 * 60);

    if (hoursDiff > 24) {
      return sendError(res, "Status can only be deleted within 24 hours", 400);
    }

    // Parse the message key
    const messageKey = JSON.parse(job.message_key);

    // Delete the status from WhatsApp
    await deleteMessage(job.jid, messageKey);

    // Mark the job as status deleted in the database
    await markStatusDeleted(req.params.jobId);

    logger.info(`Status deleted for job ${req.params.jobId}`);
    return sendSuccess(res, null, "Status deleted successfully");
  } catch (error) {
    logger.error({ err: error }, "Delete status error");
    return sendError(res, error.message || error, 500);
  }
}

/**
 * GET /scheduled - Scheduled messages page
 */
export async function showScheduled(req, res) {
  const upcoming = await getUpcomingScheduled(50);
  const countByDate = await getScheduledCountByDate();

  res.render("dashboard/scheduled", {
    title: "Scheduled Messages - WhatsApp Scheduler",
    layout: "layouts/layout",
    user: req.user,
    upcoming,
    countByDate,
  });
}

/**
 * GET /logs - System logs page
 */
export async function showLogs(req, res) {
  try {
    const { level, page = 1, limit = 100, file = "app.log" } = req.query;
    const offset = (page - 1) * parseInt(limit, 10);
    const parsedLimit = Math.min(parseInt(limit, 10) || 100, 500);

    // Get list of log files
    const logFiles = logsService.getLogFiles();

    // Get logs from selected file
    const result = await logsService.getLogsFromFile(file, {
      level: level || null,
      limit: parsedLimit,
      offset,
    });

    res.render("dashboard/logs", {
      title: "System Logs - WhatsApp Scheduler",
      layout: "layouts/layout",
      user: req.user,
      logs: result.logs || [],
      totalLogs: result.total || 0,
      hasMore: result.hasMore || false,
      currentPage: parseInt(page, 10),
      currentLevel: level || "all",
      currentFile: file,
      currentLimit: parsedLimit,
      logFiles: logFiles || [],
    });
  } catch (error) {
    logger.error({ err: error }, "Error rendering logs page");
    res.render("dashboard/logs", {
      title: "System Logs - WhatsApp Scheduler",
      layout: "layouts/layout",
      user: req.user,
      logs: [],
      totalLogs: 0,
      hasMore: false,
      currentPage: 1,
      currentLevel: "all",
      currentFile: "app.log",
      currentLimit: 100,
      logFiles: [],
      error: error.message,
    });
  }
}

/**
 * GET /logs/:filename/download - Download a log file
 */
export async function downloadLogFile(req, res) {
  try {
    const { filename } = req.params;
    const filePath = await logsService.getLogFilePath(filename);

    if (!filePath) {
      return sendError(res, "Log file not found", 404);
    }

    res.download(filePath, filename);
  } catch (error) {
    logger.error({ err: error }, "Download log file error");
    return sendError(res, error.message, 500);
  }
}

/**
 * DELETE /logs/:filename - Delete a log file
 */
export async function deleteLogFile(req, res) {
  try {
    const { filename } = req.params;
    const deleted = await logsService.deleteLogFile(filename);

    if (!deleted) {
      return sendError(res, "Log file not found", 404);
    }

    return sendSuccess(res, null, "Log file deleted successfully");
  } catch (error) {
    logger.error({ err: error }, "Delete log file error");
    return sendError(res, error.message, 500);
  }
}

/**
 * GET /settings - Settings page
 */
export async function showSettings(req, res) {
  try {
    // Import getSecurityStatus
    const { getSecurityStatus } = await import("../services/auth.js");
    const securityStatus = getSecurityStatus(req.user.userId) || {
      lastLogin: null,
      lastLoginIp: "N/A",
      passwordChangedAt: null,
      activeSessions: 1,
    };

    res.render("dashboard/settings", {
      title: "Settings - WhatsApp Scheduler",
      layout: "layouts/layout",
      user: req.user,
      securityStatus,
    });
  } catch (error) {
    logger.error({ err: error }, "Error rendering settings page");
    res.render("dashboard/settings", {
      title: "Settings - WhatsApp Scheduler",
      layout: "layouts/layout",
      user: req.user,
      securityStatus: {
        lastLogin: null,
        lastLoginIp: "N/A",
        passwordChangedAt: null,
        activeSessions: 1,
      },
    });
  }
}

/**
 * GET /api-access - API Access management page
 */
export async function showApiAccess(req, res) {
  const tokens = await apiTokens.listTokens();

  res.render("api_access/index", {
    title: "API Access - WhatsApp Scheduler",
    layout: "layouts/layout",
    user: req.user,
    tokens,
  });
}

export default {
  upload,
  showDashboard,
  showSession,
  showCompose,
  handleCompose,
  validateRecipient,
  showQueue,
  handleCancelJob,
  handleDeleteJob,
  handleDeleteStatus,
  handleRescheduleJob,
  showScheduled,
  showLogs,
  downloadLogFile,
  deleteLogFile,
  showSettings,
  showApiAccess,
};
