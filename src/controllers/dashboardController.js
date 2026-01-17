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
} from "../services/whatsapp.js";
import {
  addJob,
  getJobs,
  cancelJob,
  deleteJob,
  getQueueStats,
} from "../services/queue.js";
import {
  getUpcomingScheduled,
  rescheduleMessage,
  getScheduledCountByDate,
} from "../services/scheduler.js";
import * as contactsService from "../services/contacts.js";
import * as templatesService from "../services/templates.js";
import * as logsService from "../services/logs.js";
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
export function showDashboard(req, res) {
  const state = getConnectionState();
  const stats = getQueueStats();
  const upcoming = getUpcomingScheduled(5);
  console.log("Upcoming data: ", upcoming);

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
export function showCompose(req, res) {
  // WhatsApp Data
  const contacts = getContacts();
  const groups = getGroups();
  const channelsList = getChannels();

  // Local Data from services
  const localContacts = contactsService.getContacts();
  const contactGroups = contactsService.getGroups();
  const templates = templatesService.getAllTemplates();

  const state = getConnectionState();

  const channels = channelsList.filter(
    (channel) => channel.role !== "SUBSCRIBER",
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
    } = req.body;

    // Determine JID
    let jid;
    if (targetType === "custom") {
      jid = customNumber;
    } else {
      jid = target;
    }

    let targets = [jid];

    // Check if target is a local group ID
    if (targetType === "contact_group" && target.startsWith("lg_")) {
      const groupId = parseInt(target.replace("lg_", ""));
      const members = contactsService.getGroupContactPhones(groupId);

      if (members.length === 0) {
        return sendError(res, "Selected group has no members", 400);
      }

      targets = members.map((m) => m.phone_number);
    }

    const jobs = [];

    // Multiple files delay (3 seconds between each)
    const MULTI_FILE_DELAY_MS = 3000;

    for (const t of targets) {
      if (!t) continue;

      const normalizedJid = normalizeJid(t);
      if (!normalizedJid) continue;

      // Handle media - create separate job for each file
      const mediaFiles = req.files && req.files.length > 0 ? req.files : [null];

      for (let fileIndex = 0; fileIndex < mediaFiles.length; fileIndex++) {
        const file = mediaFiles[fileIndex];
        const mediaPath = file ? file.path : null;

        // Validate message type requirements
        if (messageType === "text" && !text) {
          return sendValidationError(res, [
            "Text is required for text messages",
          ]);
        }

        if (["image", "video", "audio"].includes(messageType) && !mediaPath) {
          return sendValidationError(res, ["Media file is required"]);
        }

        // Calculate schedule time with delay for multiple files
        let jobScheduleAt = scheduleAt || null;
        if (mediaFiles.length > 1 && fileIndex > 0) {
          // Add 3s delay for each subsequent file
          const baseTime = scheduleAt ? new Date(scheduleAt) : new Date();
          const delayedTime = new Date(
            baseTime.getTime() + fileIndex * MULTI_FILE_DELAY_MS,
          );
          jobScheduleAt = delayedTime.toISOString();
        }

        // Create job
        const job = addJob({
          jid: normalizedJid,
          type: messageType,
          text: messageType === "text" ? text : null,
          mediaPath,
          caption: ["image", "video"].includes(messageType)
            ? caption || text
            : null,
          scheduleAt: jobScheduleAt,
          recurrence: fileIndex === 0 ? recurrence : null, // Only first file gets recurrence
          ptt,
        });

        jobs.push(job);
      }
    }

    if (jobs.length === 0) {
      return sendError(res, "No valid targets found", 400);
    }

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
 * GET /queue - Message queue page
 */
export function showQueue(req, res) {
  const { status, page = 1, limit = 20 } = req.query;
  const offset = (page - 1) * limit;

  const jobs = getJobs({
    status: status || null,
    limit: parseInt(limit, 10),
    offset,
  });
  const stats = getQueueStats();
  console.log(jobs);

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
export function handleCancelJob(req, res) {
  try {
    cancelJob(req.params.jobId);
    return sendSuccess(res, null, "Job cancelled successfully");
  } catch (error) {
    logger.error({ err: error }, "Cancel job error");
    return sendError(res, error, 400);
  }
}

/**
 * DELETE /queue/:jobId - Delete a job
 */
export function handleDeleteJob(req, res) {
  try {
    const deleted = deleteJob(req.params.jobId);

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

    const job = rescheduleMessage(req.params.jobId, scheduleAt);
    return sendSuccess(res, { job }, "Job rescheduled successfully");
  } catch (error) {
    logger.error({ err: error }, "Reschedule job error");
    return sendError(res, error, 400);
  }
}

/**
 * GET /scheduled - Scheduled messages page
 */
export function showScheduled(req, res) {
  const upcoming = getUpcomingScheduled(50);
  const countByDate = getScheduledCountByDate();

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
export function downloadLogFile(req, res) {
  try {
    const { filename } = req.params;
    const filePath = logsService.getLogFilePath(filename);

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
export function deleteLogFile(req, res) {
  try {
    const { filename } = req.params;
    const deleted = logsService.deleteLogFile(filename);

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
export function showApiAccess(req, res) {
  const tokens = apiTokens.listTokens();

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
  showQueue,
  handleCancelJob,
  handleDeleteJob,
  handleRescheduleJob,
  showScheduled,
  showLogs,
  downloadLogFile,
  deleteLogFile,
  showSettings,
  showApiAccess,
};
