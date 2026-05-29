/**
 * API Tokens Service — MongoDB edition
 * Replaces the SQLite api_keys table with the ApiKey model
 */

import crypto from "crypto";
import { ApiKey } from "../models/ApiKey.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("api-tokens");
const TOKEN_PREFIX = "wask_";

function generateTokenPair() {
  const randomBytes = crypto.randomBytes(32).toString("hex");
  const token = `${TOKEN_PREFIX}${randomBytes}`;
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const prefix = `${TOKEN_PREFIX}${randomBytes.slice(0, 3)}...${randomBytes.slice(-3)}`;
  return { token, hash, prefix };
}

export async function createToken({
  name,
  expiresIn = null,
  maxRequests = null,
  allowedOrigins = null,
  rateLimit = 100,
  createdBy,
}) {
  const { token, hash, prefix } = generateTokenPair();
  let expiresAt = null;
  if (expiresIn) {
    if (typeof expiresIn === "number") {
      expiresAt = new Date(Date.now() + expiresIn * 24 * 60 * 60 * 1000);
    } else {
      expiresAt = new Date(expiresIn);
    }
  }
  const doc = await ApiKey.create({
    keyHash: hash,
    keyPrefix: prefix,
    name,
    createdBy,
    expiresAt,
    maxRequests,
    allowedOrigins: allowedOrigins || [],
    rateLimit,
    isActive: true,
    usageCount: 0,
  });
  logger.info({ tokenId: doc._id, createdBy }, "API token created");
  return {
    id: doc._id.toString(),
    name,
    token,
    expiresAt,
    maxRequests,
    rateLimit,
    allowedOrigins,
  };
}

export async function validateToken(token, origin = null) {
  if (!token || !token.startsWith(TOKEN_PREFIX)) return null;
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const key = await ApiKey.findOne({ keyHash: hash, isActive: true }).lean();
  if (!key) return null;
  if (key.expiresAt && new Date(key.expiresAt) < new Date()) {
    logger.warn({ keyId: key._id }, "Expired API key used");
    return null;
  }
  if (key.maxRequests !== null && key.usageCount >= key.maxRequests) {
    logger.warn({ keyId: key._id }, "API key usage limit reached");
    return null;
  }
  if (key.allowedOrigins && key.allowedOrigins.length > 0) {
    if (!origin || !key.allowedOrigins.includes(origin)) {
      logger.warn({ keyId: key._id, origin }, "API key origin invalid");
      return null;
    }
  }
  return { ...key, id: key._id.toString() };
}

export async function incrementTokenUsage(id) {
  await ApiKey.updateOne(
    { _id: id },
    { $inc: { usageCount: 1 }, lastUsed: new Date() },
  );
}

export async function listTokens() {
  const tokens = await ApiKey.find().sort({ createdAt: -1 }).lean();
  return tokens.map((t) => ({
    ...t,
    id: t._id.toString(),
    key_prefix: t.keyPrefix,
    created_at: t.createdAt,
    expires_at: t.expiresAt,
    max_requests: t.maxRequests,
    usage_count: t.usageCount,
    rate_limit: t.rateLimit,
    is_active: t.isActive,
    last_used: t.lastUsed,
    allowed_origins: t.allowedOrigins,
  }));
}

export async function regenerateKey(id) {
  const { token, hash, prefix } = generateTokenPair();
  const result = await ApiKey.findOneAndUpdate(
    { _id: id, isActive: true },
    { keyHash: hash, keyPrefix: prefix },
    { new: true },
  ).lean();
  if (result) {
    logger.info({ keyId: id }, "API token regenerated");
    return { id, token, prefix };
  }
  return null;
}

export async function deleteToken(id) {
  const result = await ApiKey.deleteOne({ _id: id });
  if (result.deletedCount > 0) {
    logger.info({ keyId: id }, "API token deleted");
    return true;
  }
  return false;
}

export async function getToken(id) {
  const token = await ApiKey.findById(id).lean();
  if (!token) return null;
  return {
    ...token,
    id: token._id.toString(),
    allowed_origins: token.allowedOrigins,
  };
}

export async function updateToken(
  id,
  { name, maxRequests, rateLimit, allowedOrigins, isActive },
) {
  const update = {};
  if (name !== undefined) update.name = name;
  if (maxRequests !== undefined) update.maxRequests = maxRequests;
  if (rateLimit !== undefined) update.rateLimit = rateLimit;
  if (isActive !== undefined) update.isActive = isActive;
  if (allowedOrigins !== undefined)
    update.allowedOrigins = allowedOrigins || [];
  if (Object.keys(update).length === 0) return false;
  const result = await ApiKey.updateOne({ _id: id }, update);
  return result.modifiedCount > 0;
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
