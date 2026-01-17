/**
 * API Authentication Middleware
 *
 * Validates API keys and enforces limits
 */

import { validateToken, incrementTokenUsage } from "../services/apiTokens.js";
import { ApiErrorCodes } from "./apiResponse.js";
import { logger } from "../lib/logger.js";

// In-memory rate limit store
// Map<tokenId, { count, windowStart }>
const rateLimits = new Map();

/**
 * Check rate limit for a token
 * @param {object} token - Token object
 * @returns {boolean} - True if allowed, false if limited
 */
function checkRateLimit(token) {
  const limit = token.rate_limit || 100; // Default 100 req/min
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
setInterval(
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

/**
 * API Key Authentication Middleware
 */
export function requireApiKey(req, res, next) {
  const apiKey = req.header("X-API-Key");

  if (!apiKey) {
    return res.apiError(
      ApiErrorCodes.UNAUTHORIZED,
      "Missing X-API-Key header",
      401,
    );
  }

  // Get client origin (IP or Referer domain)
  // Simple check: createToken supports specific strings
  // Here we pass IP. For strict domain checks we'd need to parse Referer/Origin header too in future
  const origin = req.ip;

  const token = validateToken(apiKey, origin);

  if (!token) {
    return res.apiError(
      ApiErrorCodes.UNAUTHORIZED,
      "Invalid or expired API key",
      401,
    );
  }

  // Check rate limit
  if (!checkRateLimit(token)) {
    return res.apiError(
      ApiErrorCodes.RATE_LIMITED,
      "Rate limit exceeded",
      429,
      { limit: token.rate_limit, window: "1m" },
    );
  }

  // Increment usage count
  incrementTokenUsage(token.id);

  // Attach token to request
  req.apiToken = token;

  next();
}

export default {
  requireApiKey,
};
