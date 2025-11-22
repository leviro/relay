/**
 * Authentication Service
 *
 * Admin authentication using Argon2 password hashing and JWT tokens
 */

import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { getDb } from '../database/index.js';
import { config } from '../lib/config.js';
import { createLogger } from '../lib/logger.js';

const logger = createLogger('auth');

// Argon2 options (OWASP recommended)
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MB
  timeCost: 3,
  parallelism: 4,
};

// JWT options
const JWT_OPTIONS = {
  expiresIn: '24h',
  issuer: 'wa-scheduler',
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
    logger.error('Password verification error:', error);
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

  const existingAdmin = db.prepare('SELECT * FROM admin_users WHERE username = ?').get(config.adminUsername);

  if (!existingAdmin) {
    const passwordHash = await hashPassword(config.adminPassword);
    db.prepare('INSERT INTO admin_users (username, password_hash) VALUES (?, ?)').run(
      config.adminUsername,
      passwordHash
    );
    logger.info(`Default admin user created: ${config.adminUsername}`);
  }
}

/**
 * Authenticate admin user
 */
export async function authenticateAdmin(username, password) {
  const db = getDb();

  const user = db.prepare('SELECT * FROM admin_users WHERE username = ?').get(username);

  if (!user) {
    logger.warn(`Login attempt for non-existent user: ${username}`);
    return null;
  }

  const isValid = await verifyPassword(password, user.password_hash);

  if (!isValid) {
    logger.warn(`Invalid password for user: ${username}`);
    return null;
  }

  // Update last login
  db.prepare('UPDATE admin_users SET last_login = CURRENT_TIMESTAMP WHERE id = ?').run(user.id);

  // Generate token
  const token = generateToken({
    userId: user.id,
    username: user.username,
  });

  logger.info(`User ${username} logged in successfully`);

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

  const user = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(userId);

  if (!user) {
    throw new Error('User not found');
  }

  const isValid = await verifyPassword(currentPassword, user.password_hash);

  if (!isValid) {
    throw new Error('Current password is incorrect');
  }

  const newHash = await hashPassword(newPassword);

  db.prepare('UPDATE admin_users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
    newHash,
    userId
  );

  logger.info(`Password changed for user ID: ${userId}`);

  return true;
}

/**
 * Generate a secure API key
 */
export function generateApiKey() {
  return `wask_${crypto.randomBytes(32).toString('hex')}`;
}

/**
 * Hash an API key for storage
 */
export async function hashApiKey(apiKey) {
  return crypto.createHash('sha256').update(apiKey).digest('hex');
}

/**
 * Create a new API key
 */
export async function createApiKey(name, permissions = ['send'], expiresAt = null) {
  const db = getDb();

  const apiKey = generateApiKey();
  const keyHash = await hashApiKey(apiKey);

  db.prepare(`
    INSERT INTO api_keys (key_hash, name, permissions, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(keyHash, name, JSON.stringify(permissions), expiresAt);

  logger.info(`API key created: ${name}`);

  // Return the unhashed key (only shown once)
  return {
    apiKey,
    name,
    permissions,
    expiresAt,
  };
}

/**
 * Validate an API key
 */
export async function validateApiKey(apiKey) {
  if (!apiKey) return null;

  const db = getDb();
  const keyHash = await hashApiKey(apiKey);

  const key = db.prepare(`
    SELECT * FROM api_keys
    WHERE key_hash = ?
    AND is_active = 1
    AND (expires_at IS NULL OR datetime(expires_at) > datetime('now'))
  `).get(keyHash);

  if (!key) return null;

  // Update last used
  db.prepare('UPDATE api_keys SET last_used = CURRENT_TIMESTAMP WHERE id = ?').run(key.id);

  return {
    id: key.id,
    name: key.name,
    permissions: JSON.parse(key.permissions || '[]'),
  };
}

/**
 * Revoke an API key
 */
export function revokeApiKey(keyId) {
  const db = getDb();
  const result = db.prepare('UPDATE api_keys SET is_active = 0 WHERE id = ?').run(keyId);
  return result.changes > 0;
}

/**
 * Get all API keys (without the actual key)
 */
export function getApiKeys() {
  const db = getDb();
  return db.prepare(`
    SELECT id, name, permissions, is_active, last_used, created_at, expires_at
    FROM api_keys
    ORDER BY created_at DESC
  `).all().map(key => ({
    ...key,
    permissions: JSON.parse(key.permissions || '[]'),
    is_active: Boolean(key.is_active),
  }));
}

/**
 * Delete an API key
 */
export function deleteApiKey(keyId) {
  const db = getDb();
  const result = db.prepare('DELETE FROM api_keys WHERE id = ?').run(keyId);
  return result.changes > 0;
}

export default {
  hashPassword,
  verifyPassword,
  generateToken,
  verifyToken,
  ensureAdminExists,
  authenticateAdmin,
  changePassword,
  generateApiKey,
  createApiKey,
  validateApiKey,
  revokeApiKey,
  getApiKeys,
  deleteApiKey,
};
