/**
 * API Controller
 *
 * Handles API endpoints for messages, templates, and tokens
 */

import path from "path";
import fs from "fs";
import { v4 as uuidv4 } from "uuid";

// checking import: import { addJob, getJob, cancelJob } from "../services/queue.js";
import { addJob, getJob, cancelJob, MessageType } from "../services/queue.js";
import templatesService from "../services/templates.js";
import apiTokens from "../services/apiTokens.js";
import { ApiErrorCodes } from "../middleware/apiResponse.js";
import whatsappService from "../services/whatsapp.js";
import { logger } from "../lib/logger.js";
import { config } from "../lib/config.js";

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
    } = req.body;
    const file = req.file;

    // Validation
    if (!to) {
      return res.apiError(
        ApiErrorCodes.VALIDATION_ERROR,
        "Recipient 'to' is required",
        400,
      );
    }

    // Normalize JID
    const jid = whatsappService.normalizeJid(to);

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
      }
    } else if (message && !req.body.type) {
      msgType = MessageType.TEXT;
    }

    // Check WhatsApp connection
    if (!whatsappService.isConnected()) {
      // We can still queue scheduled messages, but immediate ones might fail?
      // Actually queue handles connection check during processing.
      // But for API `503` requirement:
      if (!scheduleAt) {
        // For immediate messages we might want to warn or return 503 if strict
        // But let's queue it anyway, as it might reconnect.
        // User asked to handle 503.
        // "Handle 503... carefully"
        return res.apiError(
          ApiErrorCodes.SERVICE_UNAVAILABLE,
          "WhatsApp is currently disconnected",
          503,
        );
      }
    }

    const job = addJob({
      jid,
      type: msgType,
      text: message, // 'text' param for text messages
      mediaPath,
      caption,
      scheduleAt,
      recurrence,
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
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

/**
 * Get Message Status
 */
export async function getMessage(req, res) {
  try {
    const { jobId } = req.params;
    const job = getJob(jobId);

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
    const job = getJob(jobId);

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

    cancelJob(jobId);
    res.apiSuccess({ jobId, status: "cancelled" }, "Message cancelled");
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

/**
 * List Templates
 */
export async function listTemplates(req, res) {
  try {
    const templates = templatesService.getAllTemplates();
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

    const template = templatesService.getTemplateById(id);
    if (!template) {
      return res.apiError(ApiErrorCodes.NOT_FOUND, "Template not found", 404);
    }

    // Variable substitution ({{var}})
    let content = template.content;
    for (const [key, value] of Object.entries(variables)) {
      const regex = new RegExp(`{{${key}}}`, "g");
      content = content.replace(regex, value);
    }

    // TODO: Handle media templates if they exist in future (currently only text/json structure in content?)
    // Assuming template.type is 'text' for now as per schema logic

    const jid = whatsappService.normalizeJid(to);

    // Connection Check
    if (!whatsappService.isConnected() && !scheduleAt) {
      return res.apiError(
        ApiErrorCodes.SERVICE_UNAVAILABLE,
        "WhatsApp is currently disconnected",
        503,
      );
    }

    const job = addJob({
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

export async function listApiTokens(req, res) {
  try {
    const tokens = apiTokens.listTokens();
    res.apiSuccess(tokens);
  } catch (error) {
    res.apiError(ApiErrorCodes.INTERNAL_ERROR, error.message);
  }
}

export async function createApiToken(req, res) {
  try {
    const {
      name,
      expiresIn,
      maxRequests,
      allowedOrigins,
      rateLimit,
      password,
    } = req.body;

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
    const { getDb } = await import("../database/index.js");
    const db = getDb();
    const user = db
      .prepare("SELECT * FROM admin_users WHERE id = ?")
      .get(req.user.userId);

    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return res.apiError(ApiErrorCodes.UNAUTHORIZED, "Invalid password", 401);
    }

    const tokenData = apiTokens.createToken({
      name,
      expiresIn,
      maxRequests,
      allowedOrigins,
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
    const result = apiTokens.regenerateKey(id);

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
    const success = apiTokens.deleteToken(id);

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
    const token = apiTokens.getToken(id);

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
    const data = req.body;

    const success = apiTokens.updateToken(id, data);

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
