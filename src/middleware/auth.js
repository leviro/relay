/**
 * Authentication Middleware
 *
 * JWT and API key authentication for routes
 */

import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { redisConnection } from "../config/redis.js";
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS } from "../lib/authCookie.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { setRequestUser } from "../lib/requestContext.js";
import { verifyToken } from "../services/auth.js";
import { isSessionCurrent } from "../services/sessionVersion.js";
import { createRateLimitStore } from "./rateLimitStore.js";

const logger = createLogger("auth-middleware");

function normalizedLoginIp(req) {
  const clientIp = req.ip || req.socket?.remoteAddress || "unknown";
  return ipKeyGenerator(clientIp);
}

function normalizedLoginUsername(req) {
  const rawUsername = req.body?.username;
  return typeof rawUsername === "string"
    ? rawUsername.trim().toLowerCase().slice(0, 50) || "unknown"
    : "unknown";
}

export function loginIpRateLimitKey(req) {
  return normalizedLoginIp(req);
}

export function loginAccountRateLimitKey(req) {
  return normalizedLoginUsername(req);
}

export function loginRateLimitKey(req) {
  return JSON.stringify([normalizedLoginIp(req), normalizedLoginUsername(req)]);
}

/**
 * The bearer token on this request, from the cookie or the header.
 *
 * @param {import("express").Request} req
 * @returns {string|null}
 */
function tokenFromRequest(req) {
  const fromCookie = req.cookies?.[AUTH_COOKIE_NAME];
  if (fromCookie) return fromCookie;
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) return authHeader.substring(7);
  return null;
}

/**
 * Middleware to require admin authentication (JWT in cookie or header)
 *
 * A valid signature is necessary and no longer sufficient: the token's session
 * version has to still match the user's, or a copy taken before a password
 * change would keep working for the rest of its 24 hours. See
 * services/sessionVersion.js.
 */
export async function requireAuth(req, res, next) {
  const token = tokenFromRequest(req);

  if (!token) {
    return res.status(401).json({
      success: false,
      error: "Authentication required",
    });
  }

  const decoded = verifyToken(token);

  if (!decoded) {
    res.clearCookie(AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS);
    return res.status(401).json({
      success: false,
      error: "Invalid or expired token",
    });
  }

  let current;
  try {
    current = await isSessionCurrent(decoded);
  } catch (error) {
    // The database is unreachable, so whether this session is live is
    // unknown — and "unknown" must not be reported as "you are signed out",
    // which would send the operator to a login page that cannot work either.
    logger.error({ err: error }, "Could not check the session version");
    return res.status(503).json({
      success: false,
      error: "Service temporarily unavailable",
    });
  }

  if (!current) {
    res.clearCookie(AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS);
    return res.status(401).json({
      success: false,
      error: "Session has been revoked. Please log in again.",
    });
  }

  req.user = decoded;
  setRequestUser({ userId: decoded.id ?? decoded.username });
  next();
}

/**
 * Middleware for optional authentication (sets req.user if authenticated)
 */
export async function optionalAuth(req, _res, next) {
  const token = tokenFromRequest(req);

  if (token) {
    const decoded = verifyToken(token);
    // A revoked session is treated as no session at all, never as an error:
    // this middleware's contract is that the request continues either way.
    if (decoded && (await isSessionCurrent(decoded).catch(() => false))) {
      req.user = decoded;
      setRequestUser({ userId: decoded.id ?? decoded.username });
    }
  }

  next();
}

/**
 * Per-IP login rate limiter - 20 attempts per 15 minutes across all usernames.
 * Stops credential stuffing / username rotation from a single IP or IPv6 /56.
 */
export const loginIpRateLimiter = rateLimit({
  store: createRateLimitStore("login-ip"),
  windowMs: 15 * 60 * 1000,
  max: 20,
  // Only failed password attempts indicate credential stuffing; legitimate
  // operators signing in from a shared office NAT must not lock each other out.
  skipSuccessfulRequests: true,
  message: {
    success: false,
    error: "Too many login attempts. Please try again later.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: loginIpRateLimitKey,
  handler: (req, res, _next, options) => {
    logger.warn({ ip: req.ip }, "Per-IP login rate limit exceeded");
    res.status(429).json(options.message);
  },
});

const KNOWN_LOGIN_IP_TTL_SECONDS = 30 * 24 * 60 * 60;
const KNOWN_LOGIN_IP_FALLBACK_MAX = 1_000;
/** @type {Map<string, number>} */
const knownLoginIpFallback = new Map();

function knownLoginIpKey(username, req) {
  const safeUser =
    typeof username === "string"
      ? username.trim().toLowerCase().slice(0, 50)
      : "";
  if (!safeUser || safeUser === "unknown") return null;
  return `ratelimit:known-login-ip:${safeUser}:${normalizedLoginIp(req)}`;
}

/**
 * Remember an IP/subnet that has successfully authenticated as `username` so a
 * distributed botnet spraying that account from other IPs cannot lock out the
 * legitimate operator via `loginAccountRateLimiter`. The known IP remains
 * protected by `loginRateLimiter` (5/15m per IP+username) and
 * `loginIpRateLimiter` (20/15m per IP).
 */
export async function recordKnownLoginIp(username, req) {
  const key = knownLoginIpKey(username, req);
  if (!key) return;
  const expiresAt = Date.now() + KNOWN_LOGIN_IP_TTL_SECONDS * 1000;
  if (knownLoginIpFallback.size >= KNOWN_LOGIN_IP_FALLBACK_MAX) {
    knownLoginIpFallback.delete(knownLoginIpFallback.keys().next().value);
  }
  knownLoginIpFallback.set(key, expiresAt);
  try {
    await redisConnection.set(key, "1", "EX", KNOWN_LOGIN_IP_TTL_SECONDS);
  } catch {
    /* in-process fallback already recorded */
  }
}

export async function isKnownLoginIp(username, req) {
  const key = knownLoginIpKey(username, req);
  if (!key) return false;
  try {
    const found = await redisConnection.get(key);
    if (found) return true;
  } catch {
    /* fall through to in-process fallback */
  }
  const expiresAt = knownLoginIpFallback.get(key);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    knownLoginIpFallback.delete(key);
    return false;
  }
  return true;
}

/**
 * Per-account distributed login rate limiter - 15 failed attempts per 15
 * minutes across unknown IPs.
 *
 * Mounted *after* `loginRateLimiter` (5/15m per IP+username) so a single
 * attacker IP cannot burn the account-wide bucket, and skipped for IPs that
 * have previously authenticated as that account to prevent remote
 * account-lockout DoS against a single-admin self-hosted install.
 */
export const loginAccountRateLimiter = rateLimit({
  store: createRateLimitStore("login-account"),
  windowMs: 15 * 60 * 1000,
  max: 15,
  skipSuccessfulRequests: true,
  message: {
    success: false,
    error: "Too many login attempts. Please try again later.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: async (req) => {
    const username = normalizedLoginUsername(req);
    if (username === "unknown") return true;
    return isKnownLoginIp(username, req);
  },
  keyGenerator: loginAccountRateLimitKey,
  handler: (req, res, _next, options) => {
    logger.warn(
      { username: normalizedLoginUsername(req) },
      "Per-account login rate limit exceeded",
    );
    res.status(429).json(options.message);
  },
});

/**
 * Combined (IP, username) login rate limiter - 5 attempts per 15 minutes.
 *
 * Counted in Redis: an in-process counter hands every attacker a fresh budget
 * on each deploy, which is the one window where a brute-force run must not be
 * reset.
 */
export const loginRateLimiter = rateLimit({
  store: createRateLimitStore("login"),
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 attempts
  message: {
    success: false,
    error: "Too many login attempts. Please try again later.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  // Keep account-specific login limits while grouping IPv6 addresses by the
  // helper's safe subnet, preventing address rotation from bypassing limits.
  keyGenerator: loginRateLimitKey,
  handler: (req, res, _next, options) => {
    logger.warn(`Login rate limit exceeded for ${req.ip}`);
    res.status(429).json(options.message);
  },
});

/**
 * Dashboard-wide ceiling, one thousand requests a minute per client.
 *
 * Login keeps the stricter limiters above. This one is what every other
 * route shares: media, docs, uploads and the SPA fallback included. A gallery
 * and the end-to-end suite both burst past a hundred, and a thousand is still
 * about sixteen a second.
 *
 * The Jest suite shares one address in one process, so the limiter steps
 * aside when NODE_ENV is test. That skip is not a production path.
 */
export const apiRateLimiter = rateLimit({
  store: createRateLimitStore("api"),
  windowMs: 60 * 1000, // 1 minute
  max: 1000,
  skip: () => config.nodeEnv === "test",
  message: {
    success: false,
    error: "Too many requests. Please slow down.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, _next, options) => {
    logger.warn(`API rate limit exceeded for ${req.ip}`);
    res.status(429).json(options.message);
  },
});

/**
 * Strict rate limiter for sensitive operations - 5 per minute
 */
export const strictRateLimiter = rateLimit({
  store: createRateLimitStore("strict"),
  windowMs: 60 * 1000, // 1 minute
  max: 5, // 5 requests per minute
  message: {
    success: false,
    error: "Too many attempts. Please wait before trying again.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

export default {
  requireAuth,
  optionalAuth,
  loginIpRateLimiter,
  loginAccountRateLimiter,
  loginRateLimiter,
  apiRateLimiter,
  strictRateLimiter,
};
