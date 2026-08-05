/**
 * API Controller
 *
 * Handles API endpoints for messages, templates, and tokens
 */

import { cleanupFile } from "../lib/fileCleanup.js";
import { normalizeIpRules } from "../lib/ipAllowlist.js";
import { normalizeJid } from "../lib/jid.js";
import { normalizeRecurrence } from "../lib/recurrence.js";
import { ApiErrorCodes } from "../middleware/apiResponse.js";
import apiTokens from "../services/apiTokens.js";
import { addJob, cancelJob, getJob, MessageType } from "../services/queue.js";
import { getConnectionState } from "../services/sessionState.js";
import templatesService from "../services/templates.js";

/**
 * Send a message (Immediate or Scheduled)
 */
export async function sendMessage(req, res) {
  try {
    const {
      to,
      type = "text",
      message,
      caption,
      scheduleAt,
      recurrence,
      ptt,
    } = req.body;
    const file = req.file;
    const rejectValidation = (messageText) => {
      if (file?.path) cleanupFile(file.path);
      return res.apiError(ApiErrorCodes.VALIDATION_ERROR, messageText, 400);
    };

    // Validation
    if (!to) {
      return rejectValidation("Recipient 'to' is required");
    }

    // Normalize JID
    const jid = normalizeJid(to);
    if (!jid) return rejectValidation("Recipient 'to' is invalid");

    const scheduledDate = scheduleAt ? new Date(scheduleAt) : null;
    if (scheduledDate && Number.isNaN(scheduledDate.getTime())) {
      return rejectValidation("scheduleAt must be a valid date");
    }

    let normalizedRecurrence = null;
    try {
      normalizedRecurrence = normalizeRecurrence(recurrence);
    } catch (error) {
      return rejectValidation(error.message);
    }

    // Check if on WhatsApp (optional, but good for immediate feedback)
    // Note: This is an async check that might slow down the API.
    // Maybe skip for now or make it optional?
    // Let's rely on queue processing to report failure if not found.

    let mediaPath = null;
    let msgType = type;

    // Handle Media
    if (file) {
      // Move file to uploads directory if not already there (multer saves to temp or uploads usually)
      // Assuming multer config saves to 'uploads/'
      mediaPath = file.path;

      // Infer type if not provided
      if (!req.body.type) {
        if (file.mimetype.startsWith("image/")) msgType = MessageType.IMAGE;
        else if (file.mimetype.startsWith("video/"))
          msgType = MessageType.VIDEO;
        else if (file.mimetype.startsWith("audio/"))
          msgType = MessageType.AUDIO;
        else msgType = MessageType.DOCUMENT;
      }
    } else if (message && !req.body.type) {
      msgType = MessageType.TEXT;
    }

    const supportedTypes = new Set(
      Object.values(MessageType).filter((value) => value !== MessageType.ALBUM),
    );
    if (!supportedTypes.has(msgType)) {
      return rejectValidation(`Unsupported message type: ${msgType}`);
    }
    if (
      msgType === MessageType.TEXT &&
      (typeof message !== "string" || !message.trim())
    ) {
      return rejectValidation("Text messages require 'message'");
    }
    if (msgType === MessageType.TEXT && file) {
      return rejectValidation("Text messages cannot include a media file");
    }
    if (msgType !== MessageType.TEXT && !file) {
      return rejectValidation(`${msgType} messages require a media file`);
    }

    // Check WhatsApp connection
    if (getConnectionState().status !== "connected") {
      // We can still queue scheduled messages, but immediate ones might fail?
      // Actually queue handles connection check during processing.
      // But for API `503` requirement:
      if (!scheduleAt) {
        // For immediate messages we might want to warn or return 503 if strict
        // But let's queue it anyway, as it might reconnect.
        // User asked to handle 503.
        // "Handle 503... carefully"
        if (file?.path) cleanupFile(file.path);
        return res.apiError(
          ApiErrorCodes.SERVICE_UNAVAILABLE,
          "WhatsApp is currently disconnected",
          503,
        );
      }
    }

    const job = await addJob({
      jid,
      type: msgType,
      text: message, // 'text' param for text messages
      mediaPath,
      caption,
      scheduleAt,
      recurrence: normalizedRecurrence,
      ptt: ptt === true || ptt === "true",
      source: "api",
    });

    res.apiSuccess(
      {
        jobId: job.job_id,
        status: job.status,
        scheduledAt: job.schedule_at,
        createdAt: job.created_at,
      },
      scheduleAt ? "Message scheduled" : "Message queued",
      201,
    );
  } catch (error) {
    if (req.file?.path) cleanupFile(req.file.path);
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

/**
 * Get Message Status
 */
export async function getMessage(req, res) {
  try {
    const { jobId } = req.params;
    const job = await getJob(jobId);

    if (!job) {
      return res.apiError(ApiErrorCodes.NOT_FOUND, "Message not found", 404);
    }

    res.apiSuccess(job);
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

/**
 * Cancel Message
 */
export async function deleteMessage(req, res) {
  try {
    const { jobId } = req.params;
    const job = await getJob(jobId);

    if (!job) {
      return res.apiError(ApiErrorCodes.NOT_FOUND, "Message not found", 404);
    }

    if (job.status === "processing" || job.status === "completed") {
      return res.apiError(
        ApiErrorCodes.CONFLICT,
        "Cannot cancel processed message",
        409,
      );
    }

    await cancelJob(jobId);
    res.apiSuccess({ jobId, status: "cancelled" }, "Message cancelled");
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

/**
 * List Templates
 */
export async function listTemplates(_req, res) {
  try {
    const templates = await templatesService.getAllTemplates();
    res.apiSuccess(templates);
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

/**
 * Send Template
 */
export async function sendTemplate(req, res) {
  try {
    const { id } = req.params;
    const { to, variables = {}, scheduleAt } = req.body;

    if (!to) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "Recipient 'to' is required",
        400,
      );
    }

    if (scheduleAt && Number.isNaN(new Date(scheduleAt).getTime())) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "scheduleAt must be a valid date",
        400,
      );
    }

    const template = await templatesService.getTemplateById(id);
    if (!template) {
      return res.apiError(ApiErrorCodes.NOT_FOUND, "Template not found", 404);
    }

    // Variable substitution ({{var}})
    let content = template.content;
    for (const [key, value] of Object.entries(variables)) {
      content = content.split(`{{${key}}}`).join(String(value ?? ""));
    }

    // TODO: Handle media templates if they exist in future (currently only text/json structure in content?)
    // Assuming template.type is 'text' for now as per schema logic

    const jid = normalizeJid(to);
    if (!jid) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "Recipient 'to' is invalid",
        400,
      );
    }

    // Connection Check
    if (getConnectionState().status !== "connected" && !scheduleAt) {
      return res.apiError(
        ApiErrorCodes.SERVICE_UNAVAILABLE,
        "WhatsApp is currently disconnected",
        503,
      );
    }

    const job = await addJob({
      jid,
      type: MessageType.TEXT,
      text: content,
      scheduleAt,
      source: "api",
    });

    res.apiSuccess(
      {
        jobId: job.job_id,
        status: job.status,
        content, // return processed content for verification?
      },
      "Template message queued",
      201,
    );
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

// ==========================================
// Internal Token Management (JWT Protected)
// ==========================================

export async function listApiTokens(_req, res) {
  try {
    const tokens = await apiTokens.listTokens();
    res.apiSuccess(tokens);
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

export async function createApiToken(req, res) {
  try {
    const { name, expiresIn, maxRequests, allowedIps, rateLimit, password } =
      req.body;

    if (!name) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "Token name is required",
        400,
      );
    }

    // Verify admin password for security
    // Assuming req.user is set by auth middleware
    // Helper to verify password again?
    // Or assume JWT auth + password confirmation pattern?
    // User requested: "requesting the api key (token) will require the password for verification"

    if (!password) {
      return res.apiError(
        ApiErrorCodes.UNAUTHORIZED,
        "Password required for verification",
        401,
      );
    }

    // We need verifyPassword service
    const { verifyPassword } = await import("../services/auth.js");
    const { AdminUser } = await import("../models/AdminUser.js");

    const user = await AdminUser.findById(req.user.userId, {
      passwordHash: 1,
    }).lean();

    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return res.apiError(ApiErrorCodes.UNAUTHORIZED, "Invalid password", 401);
    }

    let normalizedIps;
    try {
      normalizedIps = normalizeIpRules(allowedIps);
    } catch (error) {
      return res.apiError(ApiErrorCodes.VALIDATION_ERROR, error.message, 400);
    }

    const tokenData = await apiTokens.createToken({
      name,
      expiresIn,
      maxRequests,
      allowedIps: normalizedIps,
      rateLimit,
      createdBy: req.user.userId,
    });

    res.apiSuccess(
      tokenData,
      "Token created. Save it now, it won't be shown again.",
      201,
    );
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

export async function regenerateApiToken(req, res) {
  try {
    const { id } = req.params;
    const result = await apiTokens.regenerateKey(id);

    if (!result) {
      return res.apiError(
        ApiErrorCodes.NOT_FOUND,
        "Token not found or inactive",
        404,
      );
    }

    // Return new token (shown only once)
    res.apiSuccess(result, "Token regenerated. Save the new key now!");
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

export async function deleteApiToken(req, res) {
  try {
    const { id } = req.params;
    const success = await apiTokens.deleteToken(id);

    if (!success) {
      return res.apiError(ApiErrorCodes.NOT_FOUND, "Token not found", 404);
    }

    res.apiSuccess(null, "Token deleted permanently");
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

export async function getApiToken(req, res) {
  try {
    const { id } = req.params;
    const token = await apiTokens.getToken(id);

    if (!token) {
      return res.apiError(ApiErrorCodes.NOT_FOUND, "Token not found", 404);
    }

    res.apiSuccess(token);
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

export async function updateApiToken(req, res) {
  try {
    const { id } = req.params;
    // Named fields rather than the raw body: an update that forwards req.body
    // is one added schema field away from being mass assignment.
    const { name, maxRequests, rateLimit, allowedIps, isActive } = req.body;

    let data;
    try {
      data = {
        name,
        maxRequests,
        rateLimit,
        isActive,
        ...(allowedIps === undefined
          ? {}
          : { allowedIps: normalizeIpRules(allowedIps) }),
      };
    } catch (error) {
      return res.apiError(ApiErrorCodes.VALIDATION_ERROR, error.message, 400);
    }

    const success = await apiTokens.updateToken(id, data);

    if (!success) {
      return res.apiError(
        ApiErrorCodes.NOT_FOUND,
        "Token not found or no changes",
        404,
      );
    }

    res.apiSuccess(null, "Token updated");
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

export default {
  sendMessage,
  getMessage,
  deleteMessage,
  listTemplates,
  sendTemplate,
  listApiTokens,
  createApiToken,
  regenerateApiToken,
  deleteApiToken,
  getApiToken,
  updateApiToken,
};
