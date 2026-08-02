/**
 * Authentication Service — MongoDB edition
 * Replaces the SQLite admin_users table with the AdminUser model
 */

import crypto from "node:crypto";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { AdminUser } from "../models/AdminUser.js";

const logger = createLogger("auth");

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
};

const JWT_OPTIONS = { expiresIn: "24h", issuer: "wa-scheduler" };

// Generated with the same parameters as real passwords so an unknown username
// takes the same expensive verification path as a known username.
let dummyHash = null;
let dummyHashPromise = null;

export async function hashPassword(password) {
  return argon2.hash(password, ARGON2_OPTIONS);
}

export async function initializeAuth() {
  if (dummyHash) return;
  if (!dummyHashPromise) {
    const randomPassword = crypto.randomBytes(32).toString("hex");
    dummyHashPromise = hashPassword(randomPassword).then((hash) => {
      dummyHash = hash;
    });
  }
  await dummyHashPromise;
}

export async function verifyPassword(password, hash) {
  try {
    return await argon2.verify(hash, password);
  } catch (error) {
    logger.error({ err: error }, "Password verification error");
    return false;
  }
}

export function generateToken(payload) {
  return jwt.sign(payload, config.jwtSecret, JWT_OPTIONS);
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, config.jwtSecret);
  } catch {
    return null;
  }
}

/**
 * Create default admin user if none exists
 */
export async function ensureAdminExists() {
  await initializeAuth();
  const existing = await AdminUser.findOne({
    username: config.adminUsername,
  }).lean();
  if (!existing) {
    const passwordHash = await hashPassword(config.adminPassword);
    await AdminUser.create({ username: config.adminUsername, passwordHash });
    logger.info(`Default admin user created: ${config.adminUsername}`);
  }
}

/**
 * Authenticate admin (constant-time to prevent timing attacks)
 */
export async function authenticateAdmin(username, password, ipAddress = null) {
  await initializeAuth();
  const user = await AdminUser.findOne({ username }).lean();

  const hashToVerify = user ? user.passwordHash : dummyHash;
  const isValid = await verifyPassword(password, hashToVerify);

  if (!user || !isValid) {
    logger.warn({ username }, "Failed login attempt");
    return null;
  }

  // Update last login
  await AdminUser.updateOne(
    { _id: user._id },
    { lastLogin: new Date(), lastLoginIp: ipAddress },
  );

  const token = generateToken({
    userId: user._id.toString(),
    username: user.username,
  });
  logger.info({ username }, "User logged in successfully");

  return { token, user: { id: user._id.toString(), username: user.username } };
}

export async function changePassword(userId, currentPassword, newPassword) {
  const user = await AdminUser.findById(userId).lean();
  if (!user) throw new Error("User not found");

  const isValid = await verifyPassword(currentPassword, user.passwordHash);
  if (!isValid) throw new Error("Current password is incorrect");

  const newHash = await hashPassword(newPassword);
  await AdminUser.updateOne(
    { _id: userId },
    { passwordHash: newHash, passwordChangedAt: new Date() },
  );
  logger.info(`Password changed for user ID: ${userId}`);
  return true;
}

export async function getSecurityStatus(userId) {
  const user = await AdminUser.findById(userId)
    .select("lastLogin lastLoginIp passwordChangedAt createdAt")
    .lean();
  if (!user) return null;
  return {
    lastLogin: user.lastLogin,
    lastLoginIp: user.lastLoginIp || "N/A",
    passwordChangedAt: user.passwordChangedAt || user.createdAt,
    activeSessions: 1,
  };
}

export async function changeUsername(userId, currentPassword, newUsername) {
  const user = await AdminUser.findById(userId).lean();
  if (!user) throw new Error("User not found");

  const isValid = await verifyPassword(currentPassword, user.passwordHash);
  if (!isValid) throw new Error("Current password is incorrect");

  const taken = await AdminUser.findOne({
    username: newUsername,
    _id: { $ne: userId },
  }).lean();
  if (taken) throw new Error("Username is already taken");

  await AdminUser.updateOne({ _id: userId }, { username: newUsername });
  logger.info(`Username changed for user ID: ${userId} to ${newUsername}`);
  return true;
}

export default {
  initializeAuth,
  hashPassword,
  verifyPassword,
  generateToken,
  verifyToken,
  ensureAdminExists,
  authenticateAdmin,
  changePassword,
  changeUsername,
  getSecurityStatus,
};
