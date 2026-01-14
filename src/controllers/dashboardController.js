/**
 * Dashboard Controller
 *
 * Handles dashboard-related HTTP requests
 */

import path from "path";
import fs from "fs";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";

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
  const channels = getChannels();

  // Local Data from services
  const localContacts = contactsService.getContacts();
  const contactGroups = contactsService.getGroups();
  const templates = templatesService.getAllTemplates();

  const state = getConnectionState();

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

    for (const t of targets) {
      if (!t) continue;

      const normalizedJid = normalizeJid(t);
      if (!normalizedJid) continue;

      // Handle media (take first file for now - multi-file would need per-file jobs)
      let mediaPath = null;
      if (req.files && req.files.length > 0) {
        mediaPath = req.files[0].path;
      }

      // Validate message type requirements
      if (messageType === "text" && !text) {
        return sendValidationError(res, ["Text is required for text messages"]);
      }

      if (["image", "video", "audio"].includes(messageType) && !mediaPath) {
        return sendValidationError(res, ["Media file is required"]);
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
        scheduleAt: scheduleAt || null,
        recurrence: recurrence || null,
        ptt,
      });

      jobs.push(job);
    }

    if (jobs.length === 0) {
      return sendError(res, "No valid targets found", 400);
    }

    logger.info(
      `Dashboard: ${jobs.length} Job(s) created by ${req.user.username}`
    );

    return sendSuccess(
      res,
      { job: jobs[0], count: jobs.length },
      scheduleAt
        ? "Message scheduled successfully"
        : "Message queued for sending"
    );
  } catch (error) {
    logger.error("Compose error:", error);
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
    logger.error("Cancel job error:", error);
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
    logger.error("Delete job error:", error);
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
    logger.error("Reschedule job error:", error);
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
export function showLogs(req, res) {
  const { level, page = 1, limit = 50 } = req.query;
  const offset = (page - 1) * limit;

  const logs = logsService.getLogs({
    level: level || null,
    limit: parseInt(limit, 10),
    offset,
  });

  res.render("dashboard/logs", {
    title: "System Logs - WhatsApp Scheduler",
    layout: "layouts/layout",
    user: req.user,
    logs,
    currentPage: parseInt(page, 10),
    currentLevel: level || "all",
  });
}

/**
 * GET /settings - Settings page
 */
export function showSettings(req, res) {
  res.render("dashboard/settings", {
    title: "Settings - WhatsApp Scheduler",
    layout: "layouts/layout",
    user: req.user,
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
  showSettings,
};
