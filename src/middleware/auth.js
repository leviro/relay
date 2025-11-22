/**
 * Authentication Middleware
 *
 * JWT and API key authentication for routes
 */

import { verifyToken, validateApiKey } from "../services/auth.js";
import { createLogger } from "../lib/logger.js";
import { config } from "../lib/config.js";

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
 * Middleware to require API key authentication
 */
export async function requireApiKey(req, res, next) {
  const apiKey = req.headers["x-api-key"];

  if (!apiKey) {
    return res.status(401).json({
      success: false,
      error: "API key required",
    });
  }

  const keyData = await validateApiKey(apiKey);

  if (!keyData) {
    logger.warn(`Invalid API key attempt from ${req.ip}`);
    return res.status(401).json({
      success: false,
      error: "Invalid or expired API key",
    });
  }

  req.apiKey = keyData;
  next();
}

/**
 * Middleware to check API key permissions
 */
export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.apiKey) {
      return res.status(401).json({
        success: false,
        error: "API key required",
      });
    }

    if (!req.apiKey.permissions.includes(permission)) {
      logger.warn(
        `Permission denied for key ${req.apiKey.name}: ${permission}`
      );
      return res.status(403).json({
        success: false,
        error: `Permission denied: ${permission} required`,
      });
    }

    next();
  };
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
 * Rate limiting by IP with in-memory store
 */
const rateLimitStore = new Map();

export function rateLimit({
  windowMs = 60000,
  maxRequests = 100,
  message = "Too many requests",
} = {}) {
  return (req, res, next) => {
    const key = req.ip;
    const now = Date.now();

    // Clean old entries
    const entry = rateLimitStore.get(key);
    if (entry && now - entry.startTime > windowMs) {
      rateLimitStore.delete(key);
    }

    // Get or create entry
    let current = rateLimitStore.get(key);
    if (!current) {
      current = { count: 0, startTime: now };
      rateLimitStore.set(key, current);
    }

    current.count++;

    // Check limit
    if (current.count > maxRequests) {
      logger.warn(`Rate limit exceeded for ${key}`);
      return res.status(429).json({
        success: false,
        error: message,
        retryAfter: Math.ceil((current.startTime + windowMs - now) / 1000),
      });
    }

    // Add rate limit headers
    res.setHeader("X-RateLimit-Limit", maxRequests);
    res.setHeader(
      "X-RateLimit-Remaining",
      Math.max(0, maxRequests - current.count)
    );
    res.setHeader(
      "X-RateLimit-Reset",
      Math.ceil((current.startTime + windowMs) / 1000)
    );

    next();
  };
}

/**
 * Brute force protection for login
 */
const loginAttempts = new Map();
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export function bruteForceProtection(req, res, next) {
  const key = `${req.ip}:${req.body?.username || ""}`;
  const now = Date.now();

  // Clean old entry
  const entry = loginAttempts.get(key);
  if (entry && now - entry.startTime > LOGIN_WINDOW_MS) {
    loginAttempts.delete(key);
  }

  const current = loginAttempts.get(key);

  if (current && current.count >= MAX_LOGIN_ATTEMPTS) {
    const remainingTime = Math.ceil(
      (current.startTime + LOGIN_WINDOW_MS - now) / 1000
    );
    logger.warn(`Login blocked for ${key} due to too many attempts`);
    return res.status(429).json({
      success: false,
      error: "Too many login attempts. Please try again later.",
      retryAfter: remainingTime,
    });
  }

  // Store original res.json to track failed attempts
  const originalJson = res.json.bind(res);
  res.json = function (data) {
    if (res.statusCode >= 400) {
      // Failed login, increment counter
      let attempt = loginAttempts.get(key);
      if (!attempt) {
        attempt = { count: 0, startTime: now };
        loginAttempts.set(key, attempt);
      }
      attempt.count++;
    } else {
      // Successful login, clear attempts
      loginAttempts.delete(key);
    }
    return originalJson(data);
  };

  next();
}

export default {
  requireAuth,
  requireApiKey,
  requirePermission,
  optionalAuth,
  rateLimit,
  bruteForceProtection,
};
