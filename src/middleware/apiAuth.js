/**
 * API Authentication Middleware
 *
 * Validates API keys and enforces limits
 */

import { createLogger } from "../lib/logger.js";
import { setRequestUser } from "../lib/requestContext.js";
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
 * A Redis outage does **not** let the request through. The limit shapes usage,
 * not authentication — but waving everything through removes the only
 * per-key throttle at exactly the moment the system is already unhealthy.
 * Instead the counter degrades to an in-process fixed window for the duration
 * of the outage, the same policy `rateLimitStore.js` documents for the
 * login/API/strict limiters: weaker than Redis (per-process, and it resets on
 * restart) but still a limit, and it heals by itself when Redis comes back —
 * a successful `countHit` simply stops consulting the fallback, and its
 * entries expire after one window.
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
      "API key rate limit counter unavailable in Redis — falling back to an in-process counter",
    );
    return countFallbackHit(token.id) <= limit;
  }
}

/**
 * Fixed-window counter used only while the Redis counter is unreachable.
 *
 * Keyed by API-key id; one entry per key, so the map stays bounded by the
 * number of keys, and entries older than a window are dropped on sight.
 * Insertion order is the eviction order: if the map ever grew past its cap
 * (it should not — keys are few), the oldest entry goes first.
 *
 * @param {string} tokenId
 * @returns {number} hits so far in the current window, including this one
 */
const FALLBACK_WINDOW_MS = RATE_LIMIT_WINDOW_MS;
const FALLBACK_MAX_KEYS = 10_000;
/** @type {Map<string, { hits: number, windowStart: number }>} */
const fallbackHits = new Map();

function countFallbackHit(tokenId) {
  const now = Date.now();
  for (const [key, entry] of fallbackHits) {
    if (now - entry.windowStart >= FALLBACK_WINDOW_MS) fallbackHits.delete(key);
  }
  const entry = fallbackHits.get(tokenId);
  if (!entry || now - entry.windowStart >= FALLBACK_WINDOW_MS) {
    if (!entry && fallbackHits.size >= FALLBACK_MAX_KEYS) {
      fallbackHits.delete(fallbackHits.keys().next().value);
    }
    fallbackHits.set(tokenId, { hits: 1, windowStart: now });
    return 1;
  }
  entry.hits += 1;
  return entry.hits;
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
    setRequestUser({ apiKeyId: token.id });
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
