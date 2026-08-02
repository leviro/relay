/**
 * Sanitization Middleware
 *
 * Provides XSS protection by sanitizing user input
 */

import { createLogger } from "../lib/logger.js";

const _logger = createLogger("sanitize-middleware");

/**
 * HTML entities to escape
 */
const HTML_ENTITIES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#x27;",
  "/": "&#x2F;",
  "`": "&#x60;",
  "=": "&#x3D;",
};

/**
 * Escape HTML special characters to prevent XSS
 */
export function escapeHtml(str) {
  if (typeof str !== "string") return str;
  return str.replace(/[&<>"'`=/]/g, (char) => HTML_ENTITIES[char]);
}

/**
 * Recursively sanitize an object's string values
 */
export function sanitizeObject(obj, options = {}) {
  const { skipFields = [] } = options;

  if (typeof obj === "string") {
    return escapeHtml(obj);
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeObject(item, options));
  }

  if (obj !== null && typeof obj === "object") {
    const sanitized = {};
    for (const [key, value] of Object.entries(obj)) {
      // Skip fields that should not be sanitized (like password hashes)
      if (skipFields.includes(key)) {
        sanitized[key] = value;
      } else {
        sanitized[key] = sanitizeObject(value, options);
      }
    }
    return sanitized;
  }

  return obj;
}

/**
 * Middleware to sanitize request body
 * Skip sanitization for fields that need raw input (passwords, etc.)
 */
export function sanitizeBody(options = {}) {
  const defaultOptions = {
    skipFields: [
      "password",
      "currentPassword",
      "newPassword",
      "confirmPassword",
    ],
    ...options,
  };

  return (req, _res, next) => {
    if (req.body && typeof req.body === "object") {
      req.body = sanitizeObject(req.body, defaultOptions);
    }
    next();
  };
}

/**
 * Middleware to sanitize query parameters
 */
export function sanitizeQuery(options = {}) {
  return (req, _res, next) => {
    if (req.query && typeof req.query === "object") {
      // Express 5 exposes req.query as a getter. Define a request-local value
      // instead of assigning to the getter directly.
      Object.defineProperty(req, "query", {
        configurable: true,
        enumerable: true,
        writable: true,
        value: sanitizeObject(req.query, options),
      });
    }
    next();
  };
}

/**
 * Middleware to sanitize URL parameters
 */
export function sanitizeParams(options = {}) {
  return (req, _res, next) => {
    if (req.params && typeof req.params === "object") {
      req.params = sanitizeObject(req.params, options);
    }
    next();
  };
}

/**
 * Combined sanitization middleware
 * Applies sanitization to body, query, and params
 */
export function sanitizeAll(options = {}) {
  const bodyMiddleware = sanitizeBody(options);
  const queryMiddleware = sanitizeQuery(options);
  const paramsMiddleware = sanitizeParams(options);

  return (req, res, next) => {
    bodyMiddleware(req, res, () => {
      queryMiddleware(req, res, () => {
        paramsMiddleware(req, res, next);
      });
    });
  };
}

export default {
  escapeHtml,
  sanitizeObject,
  sanitizeBody,
  sanitizeQuery,
  sanitizeParams,
  sanitizeAll,
};
