/**
 * Authentication Middleware
 *
 * JWT and API key authentication for routes
 */

import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS } from "../lib/authCookie.js";
import { createLogger } from "../lib/logger.js";
import { verifyToken } from "../services/auth.js";
import { createRateLimitStore } from "./rateLimitStore.js";

const logger = createLogger("auth-middleware");

export function loginRateLimitKey(req) {
  const clientIp = req.ip || req.socket?.remoteAddress || "unknown";
  const rawUsername = req.body?.username;
  const username =
    typeof rawUsername === "string"
      ? rawUsername.trim().toLowerCase().slice(0, 50) || "unknown"
      : "unknown";

  return JSON.stringify([ipKeyGenerator(clientIp), username]);
}

/**
 * Middleware to require admin authentication (JWT in cookie or header)
 */
export function requireAuth(req, res, next) {
  // Try to get token from cookie first, then from header
  let token = req.cookies?.[AUTH_COOKIE_NAME];

  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.substring(7);
    }
  }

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

  req.user = decoded;
  next();
}

/**
 * Middleware for optional authentication (sets req.user if authenticated)
 */
export function optionalAuth(req, _res, next) {
  let token = req.cookies?.[AUTH_COOKIE_NAME];

  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.substring(7);
    }
  }

  if (token) {
    const decoded = verifyToken(token);
    if (decoded) {
      req.user = decoded;
    }
  }

  next();
}

/**
 * Login rate limiter - 5 attempts per 15 minutes.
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
 * API rate limiter - 100 requests per minute
 */
export const apiRateLimiter = rateLimit({
  store: createRateLimitStore("api"),
  windowMs: 60 * 1000, // 1 minute
  max: 100, // 100 requests per minute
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
  loginRateLimiter,
  apiRateLimiter,
  strictRateLimiter,
};
