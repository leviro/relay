/**
 * API key DTOs.
 *
 * `keyHash` must never leave the server — a leaked hash is enough to look up a
 * token offline — so it is absent from both the projection and the DTO. Only
 * the display prefix (`wask_abc...xyz`) is exposed.
 */

import { idOf, iso, mapList, num, projection } from "./common.js";

export const API_KEY_FIELDS = [
  "keyPrefix",
  "name",
  "createdBy",
  "expiresAt",
  "maxRequests",
  "allowedOrigins",
  "rateLimit",
  "isActive",
  "usageCount",
  "lastUsed",
  "createdAt",
  "updatedAt",
];

export const API_KEY_PROJECTION = projection(API_KEY_FIELDS);

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toApiKeyDto(doc) {
  if (!doc) return null;
  const expiresAt = iso(doc.expiresAt);
  return {
    id: idOf(doc),
    name: doc.name ?? "",
    keyPrefix: doc.keyPrefix ?? null,
    key_prefix: doc.keyPrefix ?? null,
    createdBy: doc.createdBy ?? null,
    expiresAt,
    expires_at: expiresAt,
    isExpired: expiresAt ? new Date(expiresAt) < new Date() : false,
    maxRequests: doc.maxRequests ?? null,
    max_requests: doc.maxRequests ?? null,
    allowedOrigins: doc.allowedOrigins ?? [],
    allowed_origins: doc.allowedOrigins ?? [],
    rateLimit: num(doc.rateLimit, 100),
    rate_limit: num(doc.rateLimit, 100),
    isActive: doc.isActive !== false,
    is_active: doc.isActive !== false,
    usageCount: num(doc.usageCount),
    usage_count: num(doc.usageCount),
    lastUsed: iso(doc.lastUsed),
    last_used: iso(doc.lastUsed),
    createdAt: iso(doc.createdAt),
    created_at: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const toApiKeyDtoList = (docs) => mapList(docs, toApiKeyDto);

export default {
  toApiKeyDto,
  toApiKeyDtoList,
  API_KEY_FIELDS,
  API_KEY_PROJECTION,
};
