/**
 * Sanitization Middleware
 *
 * Provides XSS protection by sanitizing user input
 */

import { createLogger } from "../lib/logger.js";

const logger = createLogger("sanitize-middleware");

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
  return str.replace(/[&<>"'`=\/]/g, (char) => HTML_ENTITIES[char]);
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

  return (req, res, next) => {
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
  return (req, res, next) => {
    if (req.query && typeof req.query === "object") {
      req.query = sanitizeObject(req.query, options);
    }
    next();
  };
}

/**
 * Middleware to sanitize URL parameters
 */
export function sanitizeParams(options = {}) {
  return (req, res, next) => {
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

/**
 * Validate and sanitize SQL-like patterns to prevent injection
 * Note: This is a secondary defense - always use parameterized queries
 */
export function containsSqlInjection(str) {
  if (typeof str !== "string") return false;

  const sqlPatterns = [
    /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|UNION|ALTER|CREATE|TRUNCATE)\b)/i,
    /(--|;|\/\*|\*\/)/,
    /(\bOR\b|\bAND\b).*?=/i,
    /'.*?'/,
  ];

  return sqlPatterns.some((pattern) => pattern.test(str));
}

/**
 * Check request for potential SQL injection attempts
 */
export function sqlInjectionGuard(req, res, next) {
  const checkValue = (value) => {
    if (typeof value === "string" && containsSqlInjection(value)) {
      return true;
    }
    if (Array.isArray(value)) {
      return value.some(checkValue);
    }
    if (value !== null && typeof value === "object") {
      return Object.values(value).some(checkValue);
    }
    return false;
  };

  const suspicious =
    checkValue(req.body) || checkValue(req.query) || checkValue(req.params);

  if (suspicious) {
    logger.warn(`Potential SQL injection attempt from ${req.ip}`, {
      path: req.path,
      method: req.method,
    });
    // Don't block, just log - parameterized queries are the primary defense
  }

  next();
}

export default {
  escapeHtml,
  sanitizeObject,
  sanitizeBody,
  sanitizeQuery,
  sanitizeParams,
  sanitizeAll,
  containsSqlInjection,
  sqlInjectionGuard,
};
