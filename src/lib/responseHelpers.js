/**
 * Response Helpers
 *
 * Standardized API response helpers for consistent responses
 */

/**
 * Send a success response
 */
export function sendSuccess(
  res,
  data = null,
  message = "Success",
  statusCode = 200
) {
  const response = {
    success: true,
    message,
  };

  if (data !== null) {
    response.data = data;
  }

  return res.status(statusCode).json(response);
}

/**
 * Send an error response
 */
export function sendError(res, error, statusCode = 500, details = null) {
  const response = {
    success: false,
    error:
      typeof error === "string" ? error : error.message || "An error occurred",
  };

  if (details && process.env.NODE_ENV !== "production") {
    response.details = details;
  }

  return res.status(statusCode).json(response);
}

/**
 * Send a validation error response
 */
export function sendValidationError(res, errors) {
  return res.status(400).json({
    success: false,
    error: "Validation failed",
    validationErrors: Array.isArray(errors) ? errors : [errors],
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
