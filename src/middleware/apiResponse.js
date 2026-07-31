/**
 * API Response Middleware
 *
 * Standardizes API responses and errors
 */

import { logger } from "../lib/logger.js";

// Standard Error Codes
export const ApiErrorCodes = {
  VALIDATION_ERROR: "VALIDATION_ERROR",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  RATE_LIMITED: "RATE_LIMITED",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
  BAD_REQUEST: "BAD_REQUEST",
};

/**
 * Middleware to add response helpers
 */
export function apiResponse(req, res, next) {
  // Success Response
  res.apiSuccess = (data = {}, message = null, status = 200) => {
    const response = {
      success: true,
      data,
    };
    if (message) response.message = message;
    return res.status(status).json(response);
  };

  // Error Response
  res.apiError = (code, message, status = 500, details = null) => {
    const response = {
      success: false,
      error: {
        code,
        message,
      },
    };

    if (details) response.error.details = details;

    // Log 5xx errors
    if (status >= 500) {
      logger.error({ err: message, code, path: req.path }, "API Error");
    }

    return res.status(status).json(response);
  };

  next();
}

export default {
  apiResponse,
  ApiErrorCodes,
};
