/**
 * API Tokens Service
 *
 * Manages API key generation, validation, and lifecycle
 */

import crypto from "crypto";
import { getDb } from "../database/index.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("api-tokens");

// Token prefix for identification
const TOKEN_PREFIX = "wask_";

/**
 * Generate a secure API token
 * @returns {object} { token, hash, prefix }
 */
function generateTokenPair() {
  const randomBytes = crypto.randomBytes(32).toString("hex");
  const token = `${TOKEN_PREFIX}${randomBytes}`;
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  // Store first 3 + last 3 chars of the random part for display
  const prefix = `${TOKEN_PREFIX}${randomBytes.slice(0, 3)}...${randomBytes.slice(-3)}`;
  return { token, hash, prefix };
}

/**
 * Create a new API token
 * @param {object} data - Token data
 * @returns {object} Created token data (including raw token ONLY this time)
 */
export function createToken({
  name,
  expiresIn = null, // null = never expires
  maxRequests = null, // null = unlimited
  allowedOrigins = null, // array or null
  rateLimit = 100,
  createdBy,
}) {
  const db = getDb();
  const { token, hash, prefix } = generateTokenPair();

  let expiresAt = null;
  if (expiresIn) {
    // expiresIn can be days (number) or string with 'd'/'h' suffix handled by caller
    // For simplicity assuming caller passes ISO date string or null
    // But better to handle "days" here if passed as number
    if (typeof expiresIn === "number") {
      expiresAt = new Date(Date.now() + expiresIn * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 19)
        .replace("T", " ");
    } else {
      expiresAt = expiresIn;
    }
  }

  const originsJson = allowedOrigins ? JSON.stringify(allowedOrigins) : null;

  const result = db
    .prepare(
      `INSERT INTO api_keys (
        key_hash, key_prefix, name, created_by, expires_at, 
        max_requests, allowed_origins, rate_limit,
        is_active, usage_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
    )
    .run(
      hash,
      prefix,
      name,
      createdBy,
      expiresAt,
      maxRequests,
      originsJson,
      rateLimit,
    );

  logger.info(
    { tokenId: result.lastInsertRowid, createdBy },
    "API token created",
  );

  return {
    id: result.lastInsertRowid,
    name,
    token, // RETURNED ONLY ONCE
    expiresAt,
    maxRequests,
    rateLimit,
    allowedOrigins,
  };
}

/**
 * Validate an API token
 * @param {string} token - Raw token from request header
 * @param {string} origin - Request origin (IP or domain)
 * @returns {object|null} Token data if valid, null otherwise
 */
export function validateToken(token, origin = null) {
  if (!token || !token.startsWith(TOKEN_PREFIX)) {
    return null;
  }

  const db = getDb();
  const hash = crypto.createHash("sha256").update(token).digest("hex");

  const key = db
    .prepare("SELECT * FROM api_keys WHERE key_hash = ? AND is_active = 1")
    .get(hash);

  if (!key) {
    return null;
  }

  // Check expiry
  if (key.expires_at && new Date(key.expires_at) < new Date()) {
    logger.warn({ keyId: key.id }, "Expired API key used");
    return null;
  }

  // Check usage limit
  if (key.max_requests !== null && key.usage_count >= key.max_requests) {
    logger.warn({ keyId: key.id }, "API key usage limit reached");
    return null;
  }

  // Check allowed origins
  if (key.allowed_origins) {
    try {
      const allowed = JSON.parse(key.allowed_origins);
      if (Array.isArray(allowed) && allowed.length > 0) {
        // If origin check is required but no origin provided, fail secure?
        // Or if provided origin is not in list
        if (!origin || !allowed.includes(origin)) {
          // Also check for wildcard or partial matches if needed?
          // For now exact match + simple domain check

          // Simple strict check for now
          logger.warn({ keyId: key.id, origin }, "API key origin invalid");
          return null;
        }
      }
    } catch (e) {
      logger.error({ err: e }, "Failed to parse allowed_origins");
    }
  }

  return key;
}

/**
 * Increment usage count for a token
 */
export function incrementTokenUsage(id) {
  const db = getDb();
  db.prepare(
    "UPDATE api_keys SET usage_count = usage_count + 1, last_used = CURRENT_TIMESTAMP WHERE id = ?",
  ).run(id);
}

/**
 * List all tokens (masked)
 */
export function listTokens() {
  const db = getDb();
  const tokens = db
    .prepare(
      `SELECT 
        id, name, key_prefix, created_at, expires_at, last_used, 
        is_active, usage_count, max_requests, rate_limit, 
        allowed_origins, created_by 
      FROM api_keys 
      ORDER BY created_at DESC`,
    )
    .all();

  return tokens.map((t) => ({
    ...t,
    allowed_origins: t.allowed_origins ? JSON.parse(t.allowed_origins) : null,
  }));
}

/**
 * Regenerate (revoke) a token - generates new key but keeps settings
 * @returns {object|null} New token data with full token (shown once)
 */
export function regenerateKey(id) {
  const db = getDb();
  const { token, hash, prefix } = generateTokenPair();

  const result = db
    .prepare(
      "UPDATE api_keys SET key_hash = ?, key_prefix = ? WHERE id = ? AND is_active = 1",
    )
    .run(hash, prefix, id);

  if (result.changes > 0) {
    logger.info({ keyId: id }, "API token regenerated");
    return { id, token, prefix };
  }
  return null;
}

/**
 * Delete a token permanently
 */
export function deleteToken(id) {
  const db = getDb();
  const result = db.prepare("DELETE FROM api_keys WHERE id = ?").run(id);

  if (result.changes > 0) {
    logger.info({ keyId: id }, "API token deleted");
    return true;
  }
  return false;
}

/**
 * Get a single token by ID
 */
export function getToken(id) {
  const db = getDb();
  const token = db
    .prepare(
      `SELECT 
        id, name, key_prefix, created_at, expires_at, last_used, 
        is_active, usage_count, max_requests, rate_limit, 
        allowed_origins, created_by 
      FROM api_keys WHERE id = ?`,
    )
    .get(id);

  if (!token) return null;
  return {
    ...token,
    allowed_origins: token.allowed_origins
      ? JSON.parse(token.allowed_origins)
      : null,
  };
}

/**
 * Update token settings
 */
export function updateToken(
  id,
  { name, maxRequests, rateLimit, allowedOrigins, isActive },
) {
  const db = getDb();

  const updates = [];
  const params = [];

  if (name !== undefined) {
    updates.push("name = ?");
    params.push(name);
  }
  if (maxRequests !== undefined) {
    updates.push("max_requests = ?");
    params.push(maxRequests);
  }
  if (rateLimit !== undefined) {
    updates.push("rate_limit = ?");
    params.push(rateLimit);
  }
  if (isActive !== undefined) {
    updates.push("is_active = ?");
    params.push(isActive ? 1 : 0);
  }
  if (allowedOrigins !== undefined) {
    updates.push("allowed_origins = ?");
    params.push(allowedOrigins ? JSON.stringify(allowedOrigins) : null);
  }

  if (updates.length === 0) return false;

  params.push(id);

  const result = db
    .prepare(`UPDATE api_keys SET ${updates.join(", ")} WHERE id = ?`)
    .run(...params);

  return result.changes > 0;
}

export default {
  createToken,
  validateToken,
  incrementTokenUsage,
  listTokens,
  regenerateKey,
  deleteToken,
  getToken,
  updateToken,
};
