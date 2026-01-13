/**
 * Authentication Middleware
 *
 * JWT and API key authentication for routes
 */

import rateLimit from "express-rate-limit";
import { verifyToken } from "../services/auth.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("auth-middleware");

/**
 * Middleware to require admin authentication (JWT in cookie or header)
 */
export function requireAuth(req, res, next) {
  // Try to get token from cookie first, then from header
  let token = req.cookies?.auth_token;

  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.substring(7);
    }
  }

  if (!token) {
    if (req.path.startsWith("/api/")) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
      });
    }
    return res.redirect("/auth/login");
  }

  const decoded = verifyToken(token);

  if (!decoded) {
    res.clearCookie("auth_token");
    if (req.path.startsWith("/api/")) {
      return res.status(401).json({
        success: false,
        error: "Invalid or expired token",
      });
    }
    return res.redirect("/auth/login");
  }

  req.user = decoded;
  next();
}

/**
 * Middleware for optional authentication (sets req.user if authenticated)
 */
export function optionalAuth(req, res, next) {
  let token = req.cookies?.auth_token;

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
 * Login rate limiter - 10 attempts per 15 minutes
 */
export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 attempts
  message: {
    success: false,
    error: "Too many login attempts. Please try again later.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    // Use IP + username for more granular limiting
    return `${req.ip}:${req.body?.username || "unknown"}`;
  },
  handler: (req, res, next, options) => {
    logger.warn(`Login rate limit exceeded for ${req.ip}`);
    res.status(429).json(options.message);
  },
});

/**
 * API rate limiter - 100 requests per minute
 */
export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100, // 100 requests per minute
  message: {
    success: false,
    error: "Too many requests. Please slow down.",
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res, next, options) => {
    logger.warn(`API rate limit exceeded for ${req.ip}`);
    res.status(429).json(options.message);
  },
});

/**
 * Strict rate limiter for sensitive operations - 5 per minute
 */
export const strictRateLimiter = rateLimit({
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
