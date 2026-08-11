/**
 * Response Helpers
 *
 * Standardized API response helpers for consistent responses
 */

import { NOTIFICATION_TYPES } from "../events/notificationEvents.js";

/**
 * Send a success response
 */
export function sendSuccess(
  res,
  data = null,
  message = "Success",
  statusCode = 200,
) {
  const response = {
    success: true,
    data,
    message,
  };

  return res.status(statusCode).json(response);
}

/** What a client sees instead of an internal error's own text. */
const GENERIC_ERROR = "An unexpected error occurred";

/**
 * Signatures of a message that came from the database driver, the runtime, or
 * a stack trace rather than from a deliberate `sendError(res, "…")` string.
 *
 * Controllers pass `err.message` straight through in dozens of places, so the
 * two cannot be told apart by type — a driver message and hand-written copy
 * are both strings. Matching on content is what distinguishes them.
 *
 * Leaking these tells an attacker the collection names, the index names, the
 * absolute paths on disk, and the library versions.
 */
const INTERNAL_ERROR_PATTERNS = [
  /\bE11000\b/, // duplicate key: names the collection and the index
  /Cast to \w+ failed/i, // Mongoose CastError: names the field and model
  /Mongo(Server|Network|Parse|Runtime)?Error/i,
  /ValidationError:/,
  /\n\s+at\s/, // a stack trace
  /(?:^|\s)\/(?:home|app|usr|var|root|Users)\//, // absolute paths
  /\b(?:ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET)\b/,
  /\bnode_modules\b/,
];

/**
 * @param {unknown} error
 * @returns {{message: string, statusCode: number|null}} a client-safe message,
 *   plus the status code the error implies when it has an obvious one
 */
function describeError(error) {
  const raw =
    typeof error === "string" ? error : error?.message || "An error occurred";

  // Two driver errors have a clear HTTP meaning. Mapping them is both correct
  // HTTP and the reason their raw text never has to be shown.
  if (error?.code === 11000 || /\bE11000\b/.test(raw)) {
    return { message: "That already exists", statusCode: 409 };
  }
  if (error?.name === "CastError" || /Cast to \w+ failed/i.test(raw)) {
    return { message: "Invalid identifier", statusCode: 400 };
  }

  if (INTERNAL_ERROR_PATTERNS.some((pattern) => pattern.test(raw))) {
    return { message: GENERIC_ERROR, statusCode: null };
  }
  return { message: raw, statusCode: null };
}

/**
 * The message a client may see for this error.
 *
 * Exported so the `/api/v1` envelope in `middleware/apiResponse.js` applies
 * the same rule. That surface used to return whatever string the controller
 * passed — and its controllers pass `error.message` in dozens of catch blocks,
 * so a driver error's own text went straight out over the public API,
 * bypassing the global handler that redacts everything else.
 *
 * Outside production nothing is redacted: a developer debugging a 500 needs
 * the driver's own words.
 *
 * @param {unknown} error
 * @returns {string}
 */
export function clientSafeMessage(error) {
  const raw =
    typeof error === "string" ? error : error?.message || "An error occurred";
  if (process.env.NODE_ENV !== "production") return raw;
  return describeError(error).message;
}

/**
 * Send an error response.
 *
 * Messages are specific in the logs and generic in the response: a controller
 * that hands this an internal error gets a safe message on the wire, while
 * deliberate copy ("Campaign name is required") passes through untouched.
 * Outside production nothing is redacted, because a developer debugging a 500
 * needs the driver's own words.
 */
export function sendError(res, error, statusCode = 500, details = null) {
  const isProduction = process.env.NODE_ENV === "production";
  const described = isProduction
    ? describeError(error)
    : {
        message:
          typeof error === "string"
            ? error
            : error?.message || "An error occurred",
        statusCode: null,
      };

  const response = { success: false, error: described.message };

  if (details && !isProduction) {
    response.details = details;
  }

  const finalStatus = described.statusCode ?? statusCode;

  // One place catches "every error" the operator's own dashboard produces.
  // Only 5xx: a 400 is the app correctly refusing bad input, which is not
  // something to raise a notification about. Imported lazily and never
  // awaited so the error path stays synchronous, and a notification failure
  // can never turn one error into two.
  if (finalStatus >= 500) {
    const message =
      typeof error === "string" ? error : error?.message || described.message;
    import("../services/notifications.js")
      .then(({ notify }) =>
        notify({
          type: NOTIFICATION_TYPES.SYSTEM_ERROR,
          title: "Something went wrong",
          body: message,
          data: { status: finalStatus, path: res.req?.originalUrl ?? null },
        }),
      )
      .catch(() => {
        /* never let reporting an error raise another */
      });
  }

  return res.status(finalStatus).json(response);
}

/**
 * Send a validation error response.
 *
 * `error` carries the single reason when there is exactly one, because that is
 * the field every caller in the client renders — a lone "Validation failed"
 * toast tells the operator nothing, while `validationErrors` sits unread in the
 * payload. The array is still sent, unchanged, for the multi-problem case.
 */
export function sendValidationError(res, errors) {
  const list = Array.isArray(errors) ? errors : [errors];
  const single =
    list.length === 1 && typeof list[0] === "string" ? list[0] : null;

  return res.status(400).json({
    success: false,
    error: single ?? "Validation failed",
    validationErrors: list,
  });
}

/**
 * Send a not found response
 */
export function sendNotFound(res, resource = "Resource") {
  return res.status(404).json({
    success: false,
    error: `${resource} not found`,
  });
}

/**
 * Send an unauthorized response
 */
export function sendUnauthorized(res, message = "Authentication required") {
  return res.status(401).json({
    success: false,
    error: message,
  });
}

/**
 * Send a forbidden response
 */
export function sendForbidden(res, message = "Access denied") {
  return res.status(403).json({
    success: false,
    error: message,
  });
}

/**
 * Send a rate limit exceeded response
 */
export function sendRateLimited(res, retryAfter = 60) {
  res.setHeader("Retry-After", retryAfter);
  return res.status(429).json({
    success: false,
    error: "Too many requests",
    retryAfter,
  });
}

/**
 * Send a paginated response
 */
export function sendPaginated(res, data, pagination) {
  const { page = 1, limit = 20, total = 0 } = pagination;
  const totalPages = Math.ceil(total / limit);

  return res.json({
    success: true,
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  });
}

/**
 * Create a response helper bound to the response object
 * Usage: const respond = createResponder(res);
 *        respond.success(data);
 */
export function createResponder(res) {
  return {
    success: (data, message) => sendSuccess(res, data, message),
    error: (error, statusCode) => sendError(res, error, statusCode),
    validationError: (errors) => sendValidationError(res, errors),
    notFound: (resource) => sendNotFound(res, resource),
    unauthorized: (message) => sendUnauthorized(res, message),
    forbidden: (message) => sendForbidden(res, message),
    rateLimited: (retryAfter) => sendRateLimited(res, retryAfter),
    paginated: (data, pagination) => sendPaginated(res, data, pagination),
  };
}

export default {
  clientSafeMessage,
  sendSuccess,
  sendError,
  sendValidationError,
  sendNotFound,
  sendUnauthorized,
  sendForbidden,
  sendRateLimited,
  sendPaginated,
  createResponder,
};
