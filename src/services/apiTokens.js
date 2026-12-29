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

/**
 * Authenticate a key **and** claim one unit of its lifetime quota.
 *
 * The claim is a single conditional update rather than a read followed by an
 * increment. `maxRequests` is a promise to whoever was sold the key, and the
 * old shape — compare `usageCount`, return, increment somewhere else — let
 * every concurrent request read the same pre-limit count and all pass. Ten
 * parallel calls against a key with one unit left spent eleven.
 *
 * The read above it stays because it answers questions the update cannot: why
 * a key was refused (expired, spent, wrong address) and, importantly, whether
 * the caller's address is allowed — that check has to happen *before* anything
 * is charged to the quota, or a rejected request still costs its owner a unit.
 *
 * @param {string} token
 * @param {string|null} clientIp
 * @returns {Promise<object|null>}
 */
export async function validateToken(token, clientIp = null) {
  if (!token?.startsWith(TOKEN_PREFIX)) return null;
  // SHA-256 on purpose: the token is 32 random bytes, so there is nothing to
  // guess, and a slow password hash would be paid on every API request.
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

  const claimed = await claimTokenUse(hash);
  if (!claimed) {
    // Between the read and here, concurrent requests spent what was left — or
    // the key was revoked. Either way this request does not get to run.
    logger.warn({ keyId: key._id }, "API key usage limit reached");
    return null;
  }

  // The stored hash stays in this function; callers only get what they need to
  // enforce limits and attribute the request.
  const { keyHash: _keyHash, ...safe } = claimed;
  return { ...safe, id: claimed._id.toString() };
}

/**
 * Increment `usageCount` only if the key is still live and still under its
 * limit, in one operation, and return what it became.
 *
 * @param {string} hash
 * @returns {Promise<object|null>}
 */
async function claimTokenUse(hash) {
  const now = new Date();
  return ApiKey.findOneAndUpdate(
    {
      keyHash: hash,
      isActive: true,
      $and: [
        // `null` also matches a document where the field is absent.
        { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
        {
          $or: [
            { maxRequests: null },
            { $expr: { $lt: ["$usageCount", "$maxRequests"] } },
          ],
        },
      ],
    },
    { $inc: { usageCount: 1 }, $set: { lastUsed: now } },
    { returnDocument: "after" },
  ).lean();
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
  if (typeof id !== "string" || !id) return false;
  const update = {};
  if (typeof name === "string") update.name = name;
  if (maxRequests === null) {
    update.maxRequests = null;
  } else if (typeof maxRequests === "number" && Number.isFinite(maxRequests)) {
    update.maxRequests = maxRequests;
  }
  if (rateLimit === null) {
    update.rateLimit = null;
  } else if (typeof rateLimit === "number" && Number.isFinite(rateLimit)) {
    update.rateLimit = rateLimit;
  }
  if (typeof isActive === "boolean") update.isActive = isActive;
  if (allowedIps !== undefined) {
    const ips = [];
    if (Array.isArray(allowedIps)) {
      for (const ip of allowedIps) {
        if (typeof ip === "string") ips.push(ip);
      }
    }
    update.allowedIps = ips;
  }
  if (Object.keys(update).length === 0) return false;
  const result = await ApiKey.updateOne({ _id: id }, update);
  return result.modifiedCount > 0;
}

export default {
  createToken,
  validateToken,
  listTokens,
  regenerateKey,
  deleteToken,
  getToken,
  updateToken,
};
