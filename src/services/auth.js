/**
 * Authentication Service
 *
 * Admin authentication using Argon2 password hashing and JWT tokens
 */

import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { getDb } from "../database/index.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("auth");

// Argon2 options (OWASP recommended)
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MB
  timeCost: 3,
  parallelism: 4,
};

// JWT options
const JWT_OPTIONS = {
  expiresIn: "24h",
  issuer: "wa-scheduler",
};

/**
 * Hash a password using Argon2
 */
export async function hashPassword(password) {
  return argon2.hash(password, ARGON2_OPTIONS);
}

/**
 * Verify a password against a hash
 */
export async function verifyPassword(password, hash) {
  try {
    return await argon2.verify(hash, password);
  } catch (error) {
    logger.error("Password verification error:", error);
    return false;
  }
}

/**
 * Generate a JWT token
 */
export function generateToken(payload) {
  return jwt.sign(payload, config.jwtSecret, JWT_OPTIONS);
}

/**
 * Verify a JWT token
 */
export function verifyToken(token) {
  try {
    return jwt.verify(token, config.jwtSecret);
  } catch (error) {
    return null;
  }
}

/**
 * Create the default admin user if not exists
 */
export async function ensureAdminExists() {
  const db = getDb();

  const existingAdmin = db
    .prepare("SELECT * FROM admin_users WHERE username = ?")
    .get(config.adminUsername);

  if (!existingAdmin) {
    const passwordHash = await hashPassword(config.adminPassword);
    db.prepare(
      "INSERT INTO admin_users (username, password_hash) VALUES (?, ?)"
    ).run(config.adminUsername, passwordHash);
    logger.info(`Default admin user created: ${config.adminUsername}`);
  }
}

/**
 * Dummy hash for constant-time authentication
 * Pre-computed Argon2 hash to use when user doesn't exist
 * This ensures authentication always takes the same time
 */
const DUMMY_HASH =
  "$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQxMjM0NTY3OA$xvJP0aLJz3P6xvJP0aLJz3P6xvJP0aLJz3P6xvJP0aLJz3P6";

/**
 * Authenticate admin user (constant-time to prevent timing attacks)
 *
 * Security: Always hashes the password even if user doesn't exist
 * This prevents attackers from enumerating valid usernames by
 * measuring response time differences.
 */
export async function authenticateAdmin(username, password) {
  const db = getDb();

  const user = db
    .prepare("SELECT * FROM admin_users WHERE username = ?")
    .get(username);

  // Use dummy hash if user doesn't exist (constant-time operation)
  const hashToVerify = user ? user.password_hash : DUMMY_HASH;

  // Always verify password, even if user doesn't exist
  const isValid = await verifyPassword(password, hashToVerify);

  // Only return success if BOTH user exists AND password is valid
  if (!user || !isValid) {
    // Generic log message, same for both cases
    logger.warn({ username }, "Failed login attempt");
    return null;
  }

  // Update last login
  db.prepare(
    "UPDATE admin_users SET last_login = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(user.id);

  // Generate token
  const token = generateToken({
    userId: user.id,
    username: user.username,
  });

  logger.info({ username }, "User logged in successfully");

  return {
    token,
    user: {
      id: user.id,
      username: user.username,
    },
  };
}

/**
 * Change admin password
 */
export async function changePassword(userId, currentPassword, newPassword) {
  const db = getDb();

  const user = db.prepare("SELECT * FROM admin_users WHERE id = ?").get(userId);

  if (!user) {
    throw new Error("User not found");
  }

  const isValid = await verifyPassword(currentPassword, user.password_hash);

  if (!isValid) {
    throw new Error("Current password is incorrect");
  }

  const newHash = await hashPassword(newPassword);

  db.prepare(
    "UPDATE admin_users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(newHash, userId);

  logger.info(`Password changed for user ID: ${userId}`);

  return true;
}

export default {
  hashPassword,
  verifyPassword,
  generateToken,
  verifyToken,
  ensureAdminExists,
  authenticateAdmin,
  changePassword,
};
