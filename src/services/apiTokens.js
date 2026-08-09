/**
 * API Tokens Service
 *
 * Issues and verifies the `X-API-Key` credentials for the /api/v1 surface,
 * backed by the ApiKey model.
 */

import crypto from "node:crypto";
import {
  API_KEY_PROJECTION,
  toApiKeyDto,
  toApiKeyDtoList,
} from "../dto/index.js";
import { optionalDate } from "../lib/dates.js";
import { isIpAllowed } from "../lib/ipAllowlist.js";
import { createLogger } from "../lib/logger.js";
import { ApiKey } from "../models/ApiKey.js";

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
  allowedIps = null,
  rateLimit = 100,
  createdBy,
}) {
  const { token, hash, prefix } = generateTokenPair();
  let expiresAt = null;
  if (expiresIn) {
    expiresAt =
      typeof expiresIn === "number"
        ? new Date(Date.now() + expiresIn * 24 * 60 * 60 * 1000)
        : optionalDate(expiresIn, "expiry date");
  }
  const doc = await ApiKey.create({
    keyHash: hash,
    keyPrefix: prefix,
    name,
    createdBy,
    expiresAt,
    maxRequests,
    allowedIps: allowedIps || [],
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
    allowedIps,
  };
}

export async function validateToken(token, clientIp = null) {
  if (!token?.startsWith(TOKEN_PREFIX)) return null;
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
  // The address is asserted by the network rather than by the caller, which
  // is what the old Origin-header check could never be: any non-browser client
  // holding a stolen key just sent the expected header and passed.
  if (!isIpAllowed(clientIp, key.allowedIps)) {
    logger.warn(
      { keyId: key._id, clientIp },
      "API key used from a disallowed address",
    );
    return null;
  }
  // The stored hash stays in this function; callers only get what they need to
  // enforce limits and attribute the request.
  const { keyHash: _keyHash, ...safe } = key;
  return { ...safe, id: key._id.toString() };
}

export async function incrementTokenUsage(id) {
  await ApiKey.updateOne(
    { _id: id },
    { $inc: { usageCount: 1 }, $set: { lastUsed: new Date() } },
  );
}

export async function listTokens() {
  // `keyHash` is deliberately outside the projection — a token hash must never
  // reach an HTTP response.
  const tokens = await ApiKey.find({}, API_KEY_PROJECTION)
    .sort({ createdAt: -1 })
    .lean();
  return toApiKeyDtoList(tokens);
}

export async function regenerateKey(id) {
  const { token, hash, prefix } = generateTokenPair();
  const result = await ApiKey.findOneAndUpdate(
    { _id: id, isActive: true },
    { keyHash: hash, keyPrefix: prefix },
    { returnDocument: "after" },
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
  const token = await ApiKey.findById(id, API_KEY_PROJECTION).lean();
  return toApiKeyDto(token);
}

export async function updateToken(
  id,
  { name, maxRequests, rateLimit, allowedIps, isActive },
) {
  const update = {};
  if (name !== undefined) update.name = name;
  if (maxRequests !== undefined) update.maxRequests = maxRequests;
  if (rateLimit !== undefined) update.rateLimit = rateLimit;
  if (isActive !== undefined) update.isActive = isActive;
  if (allowedIps !== undefined) update.allowedIps = allowedIps || [];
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
