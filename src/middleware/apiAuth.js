/**
 * API Authentication Middleware
 *
 * Validates API keys and enforces limits
 */

import { incrementTokenUsage, validateToken } from "../services/apiTokens.js";
import { ApiErrorCodes } from "./apiResponse.js";

// In-memory rate limit store
// Map<tokenId, { count, windowStart }>
const rateLimits = new Map();

/**
 * Check rate limit for a token
 * @param {object} token - Token object
 * @returns {boolean} - True if allowed, false if limited
 */
function checkRateLimit(token) {
  const limit = token.rateLimit ?? token.rate_limit ?? 100;
  const now = Date.now();
  const windowSize = 60 * 1000; // 1 minute

  let usage = rateLimits.get(token.id);

  if (!usage || now - usage.windowStart > windowSize) {
    // Reset window
    usage = { count: 1, windowStart: now };
  } else {
    // Increment count
    usage.count++;
  }

  rateLimits.set(token.id, usage);

  return usage.count <= limit;
}

/**
 * Clean up old rate limit entries every hour
 */
const cleanupTimer = setInterval(
  () => {
    const now = Date.now();
    const windowSize = 60 * 1000;
    for (const [id, usage] of rateLimits.entries()) {
      if (now - usage.windowStart > windowSize) {
        rateLimits.delete(id);
      }
    }
  },
  60 * 60 * 1000,
);
cleanupTimer.unref?.();

/**
 * API Key Authentication Middleware
 */
export async function requireApiKey(req, res, next) {
  try {
    const apiKey = req.header("X-API-Key");

    if (!apiKey) {
      return res.apiError(
        ApiErrorCodes.UNAUTHORIZED,
        "Missing X-API-Key header",
        401,
      );
    }

    // Browser-origin restrictions use the Origin header. Falling back to the
    // trusted client IP preserves support for server-to-server allowlists.
    const origin = req.get("origin") || req.ip;
    const token = await validateToken(apiKey, origin);

    if (!token) {
      return res.apiError(
        ApiErrorCodes.UNAUTHORIZED,
        "Invalid or expired API key",
        401,
      );
    }

    if (!checkRateLimit(token)) {
      const limit = token.rateLimit ?? token.rate_limit ?? 100;
      return res.apiError(
        ApiErrorCodes.RATE_LIMITED,
        "Rate limit exceeded",
        429,
        { limit, window: "1m" },
      );
    }

    // Usage persistence is part of authentication accounting. Awaiting it
    // prevents requests from escaping limits when the database update fails.
    await incrementTokenUsage(token.id);
    req.apiToken = token;
    return next();
  } catch (error) {
    return res.apiError(
      ApiErrorCodes.INTERNAL_ERROR,
      "API authentication failed",
      500,
      process.env.NODE_ENV === "production" ? null : error.message,
    );
  }
}

export default {
  requireApiKey,
};
