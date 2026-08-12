/**
 * API Response Middleware
 *
 * Standardizes API responses and errors
 */

import { NOTIFICATION_TYPES } from "../events/notificationEvents.js";
import { logger } from "../lib/logger.js";
import { clientSafeMessage } from "../lib/responseHelpers.js";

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
    // The `code` is the contract and travels untouched; the message is prose
    // and, in production, is only allowed out if it was written for a client.
    // The controllers on this surface pass `error.message` through in dozens
    // of catch blocks, which is how a Mongo driver error — collection names,
    // index names, absolute paths — reached the public API intact.
    const response = {
      success: false,
      error: {
        code,
        message: clientSafeMessage(message),
      },
    };

    // `details` is structured data a caller chose to publish (a rate limit and
    // its window, a list of invalid fields), not error text, so it is not
    // redacted here — the one place that passed raw error text guards it
    // itself. See middleware/apiAuth.js.
    if (details) response.error.details = details;

    // Log 5xx errors — with the original message, which is the whole point of
    // the split: specific in the logs, generic on the wire.
    if (status >= 500) {
      logger.error({ err: message, code, path: req.path }, "API Error");
    }

    // Only the public integration surface, and only real failures.
    //
    // This middleware is mounted on the dashboard's own routes too, where a
    // 4xx is an operator mistyping a form — "wrong password" is feedback for
    // the field they are looking at, not an incident worth a desktop popup.
    // A 404 is skipped everywhere, since probing for endpoints is noise.
    const isPublicApi = req.originalUrl?.startsWith("/api/v1/");
    if (status !== 404 && (isPublicApi || status >= 500)) {
      import("../services/notifications.js")
        .then(({ notify }) =>
          notify({
            type: NOTIFICATION_TYPES.API_ERROR,
            title: `API error ${status}`,
            // The message only. The endpoint and method were noise in a
            // popup; they are in the audit log for anyone who needs them.
            body: message,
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
