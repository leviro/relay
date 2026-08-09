/**
 * API Response Middleware
 *
 * Standardizes API responses and errors
 */

import { NOTIFICATION_TYPES } from "../events/notificationEvents.js";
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

    // One place catches every v1 API failure. Auth and rate-limit rejections
    // are included on purpose — a key that suddenly stops working is exactly
    // what an integrator will phone about — but 404s are not, since probing
    // for endpoints is background noise. Lazily imported and never awaited so
    // the error path stays synchronous.
    if (status !== 404) {
      import("../services/notifications.js")
        .then(({ notify }) =>
          notify({
            type: NOTIFICATION_TYPES.API_ERROR,
            title: `API error ${status}`,
            body: `${req.method} ${req.originalUrl} — ${message}`,
            link: "/api-access",
            data: { code, status },
          }),
        )
        .catch(() => {
          /* never let reporting an error raise another */
        });
    }

    return res.status(status).json(response);
  };

  next();
}

export default {
  apiResponse,
  ApiErrorCodes,
};
