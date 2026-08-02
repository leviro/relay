/**
 * Audit log DTO.
 *
 * `details` is a free-form Mixed field, so anything a caller stuffed into it
 * would otherwise be echoed verbatim. It is passed through, but any key that
 * looks like a credential is redacted first.
 */

import { idOf, iso, mapList, num, projection } from "./common.js";

export const AUDIT_FIELDS = [
  "user",
  "role",
  "action",
  "category",
  "result",
  "method",
  "url",
  "statusCode",
  "ip",
  "userAgent",
  "duration",
  "details",
  "errorMsg",
  "timestamp",
];

export const AUDIT_PROJECTION = projection(AUDIT_FIELDS);

const SECRET_KEY = /(pass|secret|token|key|auth|cookie|credential)/i;

/**
 * @param {unknown} value
 * @param {number} [depth]
 * @returns {unknown}
 */
function redact(value, depth = 0) {
  if (depth > 4 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  const safe = {};
  for (const [key, nested] of Object.entries(value)) {
    safe[key] = SECRET_KEY.test(key) ? "[redacted]" : redact(nested, depth + 1);
  }
  return safe;
}

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toAuditDto(doc) {
  if (!doc) return null;
  const timestamp = iso(doc.timestamp) ?? iso(doc.createdAt);
  return {
    id: idOf(doc),
    _id: idOf(doc),
    user: doc.user ?? "system",
    role: doc.role ?? "user",
    action: doc.action ?? "",
    category: doc.category ?? "system",
    result: doc.result ?? "success",
    method: doc.method ?? null,
    url: doc.url ?? null,
    statusCode: doc.statusCode ?? null,
    ip: doc.ip ?? null,
    userAgent: doc.userAgent ?? null,
    duration: doc.duration === undefined ? null : num(doc.duration),
    details: redact(doc.details ?? {}),
    errorMsg: doc.errorMsg ?? null,
    timestamp,
    createdAt: timestamp,
  };
}

export const toAuditDtoList = (docs) => mapList(docs, toAuditDto);

export default { toAuditDto, toAuditDtoList, AUDIT_FIELDS, AUDIT_PROJECTION };
