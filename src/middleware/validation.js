/**
 * Validation Middleware
 *
 * Input validation using Zod schemas
 */

import { z } from "zod";
import { createLogger } from "../lib/logger.js";

const _logger = createLogger("validation");

function setRequestValue(req, key, value) {
  Object.defineProperty(req, key, {
    configurable: true,
    enumerable: true,
    writable: true,
    value,
  });
}

/**
 * Validate request body against a Zod schema
 */
export function validateBody(schema) {
  return (req, res, next) => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: "Validation failed",
          details: error.issues.map((err) => ({
            field: err.path.join("."),
            message: err.message,
          })),
        });
      }
      next(error);
    }
  };
}

/**
 * Validate request query parameters against a Zod schema
 */
export function validateQuery(schema) {
  return (req, res, next) => {
    try {
      setRequestValue(req, "query", schema.parse(req.query));
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: "Invalid query parameters",
          details: error.issues.map((err) => ({
            field: err.path.join("."),
            message: err.message,
          })),
        });
      }
      next(error);
    }
  };
}

/**
 * Validate request params against a Zod schema
 */
export function validateParams(schema) {
  return (req, res, next) => {
    try {
      req.params = schema.parse(req.params);
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: "Invalid URL parameters",
          details: error.issues.map((err) => ({
            field: err.path.join("."),
            message: err.message,
          })),
        });
      }
      next(error);
    }
  };
}

// Common validation schemas
export const schemas = {
  // Login schema
  login: z.object({
    username: z.string().min(1, "Username is required").max(50),
    password: z.string().min(1, "Password is required"),
  }),

  // Send message schema
  sendMessage: z
    .object({
      jid: z.string().min(1, "JID is required"),
      type: z.enum(["text", "image", "video", "audio"]).default("text"),
      text: z.string().optional(),
      media: z.string().optional(),
      caption: z.string().optional(),
      schedule_at: z.string().datetime().optional().nullable(),
    })
    .refine(
      (data) => {
        if (data.type === "text" && !data.text) {
          return false;
        }
        if (["image", "video", "audio"].includes(data.type) && !data.media) {
          return false;
        }
        return true;
      },
      {
        message:
          "Text is required for text messages, media is required for media messages",
      },
    ),

  // Change password schema
  changePassword: z.object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters"),
  }),

  // Schedule message schema
  scheduleMessage: z.object({
    jid: z.string().min(1, "JID is required"),
    type: z.enum(["text", "image", "video", "audio"]).default("text"),
    text: z.string().optional(),
    mediaPath: z.string().optional(),
    mediaUrl: z.string().url().optional(),
    caption: z.string().optional(),
    scheduleAt: z.string().datetime("Invalid datetime format"),
  }),

  // Reschedule schema
  reschedule: z.object({
    scheduleAt: z.string().datetime("Invalid datetime format"),
  }),

  // Pagination query schema
  pagination: z.object({
    page: z.string().transform(Number).default("1"),
    limit: z.string().transform(Number).default("20"),
    status: z.string().optional(),
  }),

  // Job ID param schema
  jobId: z.object({
    jobId: z.string().uuid("Invalid job ID"),
  }),
};

/**
 * Sanitize HTML to prevent XSS
 */
export function sanitizeHtml(input) {
  if (typeof input !== "string") return input;

  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;")
    .replace(/\//g, "&#x2F;");
}

/**
 * Middleware to sanitize all string inputs
 */
export function sanitizeInputs(req, _res, next) {
  const sanitizeObject = (obj) => {
    if (!obj || typeof obj !== "object") return obj;

    for (const key in obj) {
      if (typeof obj[key] === "string") {
        obj[key] = sanitizeHtml(obj[key]);
      } else if (typeof obj[key] === "object") {
        sanitizeObject(obj[key]);
      }
    }
    return obj;
  };

  if (req.body) sanitizeObject(req.body);
  if (req.query) sanitizeObject(req.query);

  next();
}

export function validateJobId(req, res, next) {
  const jobId = req.params.jobId;
  if (!jobId) {
    return res.status(400).json({ error: "Job ID is required" });
  }
  next();
}

export default {
  validateBody,
  validateQuery,
  validateParams,
  schemas,
  sanitizeHtml,
  sanitizeInputs,
};
