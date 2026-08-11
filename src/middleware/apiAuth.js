/**
 * API Authentication Middleware
 *
 * Validates API keys and enforces limits
 */

import { createLogger } from "../lib/logger.js";
import { validateToken } from "../services/apiTokens.js";
import { ApiErrorCodes } from "./apiResponse.js";
import { countHit } from "./rateLimitStore.js";

const logger = createLogger("api-auth");

const RATE_LIMIT_WINDOW_MS = 60 * 1000;

/**
 * Check (and record) one request against a token's per-minute limit.
 *
 * Counted in Redis rather than a module-level Map: the old counter reset on
 * every deploy and was per process, so a second API instance silently doubled
 * every key's effective limit. A key's quota is a billing-adjacent promise —
 * it has to mean the same thing regardless of how many processes are serving.
 *
 * A Redis outage lets the request through: this limit exists to shape usage,
 * not to authenticate, and `validateToken` has already run. Failing closed
 * here would turn a Redis blip into a total API outage.
 *
 * @param {object} token
 * @returns {Promise<boolean>} whether the request is within the limit
 */
async function checkRateLimit(token) {
  const limit = token.rateLimit ?? token.rate_limit ?? 100;
  try {
    const hits = await countHit("apikey", token.id, RATE_LIMIT_WINDOW_MS);
    return hits <= limit;
  } catch (error) {
    logger.error(
      { err: error, tokenId: token.id },
      "API key rate limit counter unavailable — allowing the request",
    );
    return true;
  }
}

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

    // `req.ip`, never the Origin header: Origin is set by the caller, so it
    // constrains browsers and nothing else — exactly the wrong threat model
    // for a server-side key. This needs `trust proxy` configured correctly or
    // every request appears to come from the load balancer.
    //
    // This also claims one unit of the key's lifetime quota, atomically. It
    // used to be a separate increment after the check, which let concurrent
    // requests all read the same pre-limit count and all pass.
    const token = await validateToken(apiKey, req.ip);

    if (!token) {
      return res.apiError(
        ApiErrorCodes.UNAUTHORIZED,
        "Invalid or expired API key",
        401,
      );
    }

    if (!(await checkRateLimit(token))) {
      const limit = token.rateLimit ?? token.rate_limit ?? 100;
      return res.apiError(
        ApiErrorCodes.RATE_LIMITED,
        "Rate limit exceeded",
        429,
        { limit, window: "1m" },
      );
    }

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
