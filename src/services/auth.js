/**
 * Authentication Service
 *
 * Dashboard sign-in against the AdminUser model.
 */

import crypto from "node:crypto";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import {
  SECURITY_STATUS_PROJECTION,
  toSecurityStatusDto,
} from "../dto/index.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { AdminUser } from "../models/AdminUser.js";
import { revokeSessions } from "./sessionVersion.js";

const logger = createLogger("auth");

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
};

/**
 * The `iss` every token is minted with and verified against.
 *
 * Renaming it **signs every existing session out**, once, at the deploy that
 * carries the rename: a token minted under the old issuer fails
 * `JWT_VERIFY_OPTIONS` below and the operator lands on the login page. That is
 * a deliberate one-time cost rather than an oversight — the alternative is
 * accepting two issuers for ever, which weakens the check that makes `iss`
 * worth asserting at all, to save a single sign-in.
 */
const JWT_ISSUER = "leviro-relay";
const JWT_ALGORITHM = "HS256";
const JWT_OPTIONS = {
  expiresIn: "24h",
  issuer: JWT_ISSUER,
  algorithm: JWT_ALGORITHM,
};
/**
 * Verification has to assert the algorithm and the issuer, not just the
 * signature. Without `algorithms`, the library decides from the token's own
 * header — which is the attacker-controlled half — and an `iss` that is signed
 * but never checked is decoration.
 */
const JWT_VERIFY_OPTIONS = {
  issuer: JWT_ISSUER,
  algorithms: [JWT_ALGORITHM],
};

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
    return jwt.verify(token, config.jwtSecret, JWT_VERIFY_OPTIONS);
  } catch {
    return null;
  }
}

/**
 * Create default admin user if none exists
 */
export async function ensureAdminExists() {
  await initializeAuth();
  const existing = await AdminUser.exists({ username: config.adminUsername });
  if (!existing) {
    const passwordHash = await hashPassword(config.adminPassword);
    await AdminUser.create({ username: config.adminUsername, passwordHash });
    logger.info(`Default admin user created: ${config.adminUsername}`);
    return;
  }
  // Development only, and only when this machine generated the password
  // rather than an operator setting one: the boot banner prints it, so it has
  // to still be the password that works. Never reached in production, where
  // ADMIN_PASSWORD is required and the flag is therefore false.
  if (config.adminPasswordIsGenerated) {
    const passwordHash = await hashPassword(config.adminPassword);
    await AdminUser.updateOne(
      { username: config.adminUsername },
      { $set: { passwordHash } },
    );
    logger.warn(
      `Development admin password reset to the generated one for ${config.adminUsername}`,
    );
  }
}

/**
 * Authenticate admin (constant-time to prevent timing attacks)
 */
export async function authenticateAdmin(username, password, ipAddress = null) {
  await initializeAuth();
  if (typeof username !== "string" || typeof password !== "string") return null;
  const user = await AdminUser.findOne(
    { username },
    { username: 1, passwordHash: 1, sessionVersion: 1 },
  ).lean();

  const hashToVerify = user ? user.passwordHash : dummyHash;
  const isValid = await verifyPassword(password, hashToVerify);

  if (!user || !isValid) {
    logger.warn({ username }, "Failed login attempt");
    return null;
  }

  // Update last login
  await AdminUser.updateOne(
    { _id: user._id },
    { $set: { lastLogin: new Date(), lastLoginIp: ipAddress } },
  );

  const token = generateToken({
    userId: user._id.toString(),
    username: user.username,
    // The counter this token is bound to. Every request re-checks it, so
    // bumping it (a password change, "sign out everywhere") kills this token
    // wherever it has got to.
    sv: Number(user.sessionVersion) || 0,
  });
  logger.info({ username }, "User logged in successfully");

  return { token, user: { id: user._id.toString(), username: user.username } };
}

export async function changePassword(userId, currentPassword, newPassword) {
  const user = await AdminUser.findById(userId, { passwordHash: 1 }).lean();
  if (!user) throw new Error("User not found");

  const isValid = await verifyPassword(currentPassword, user.passwordHash);
  if (!isValid) throw new Error("Current password is incorrect");

  const newHash = await hashPassword(newPassword);
  await AdminUser.updateOne(
    { _id: userId },
    { passwordHash: newHash, passwordChangedAt: new Date() },
  );
  // The point of changing a password under duress is that whoever has the old
  // one stops being able to act. Clearing the caller's own cookie never
  // reached the copy of the token somebody else took.
  await revokeSessions(userId);
  logger.info(`Password changed for user ID: ${userId}`);
  return true;
}

export async function getSecurityStatus(userId) {
  const user = await AdminUser.findById(
    userId,
    SECURITY_STATUS_PROJECTION,
  ).lean();
  return toSecurityStatusDto(user);
}

export async function changeUsername(userId, currentPassword, newUsername) {
  if (typeof userId !== "string" || !userId) throw new Error("User not found");
  if (typeof newUsername !== "string" || !newUsername.trim()) {
    throw new Error("Invalid username");
  }
  const user = await AdminUser.findById(userId, { passwordHash: 1 }).lean();
  if (!user) throw new Error("User not found");

  const isValid = await verifyPassword(currentPassword, user.passwordHash);
  if (!isValid) throw new Error("Current password is incorrect");

  const taken = await AdminUser.exists({
    username: newUsername,
    _id: { $ne: userId },
  });
  if (taken) throw new Error("Username is already taken");

  await AdminUser.updateOne({ _id: userId }, { username: newUsername });
  // Existing tokens carry the old username in their payload, and the endpoint
  // already forced a re-login for the caller — so revoke them properly rather
  // than leaving copies authenticating under a name that no longer exists.
  await revokeSessions(userId);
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
