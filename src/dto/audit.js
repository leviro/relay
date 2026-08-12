/**
 * Audit log DTO.
 *
 * `details` is a free-form Mixed field, so anything a caller stuffed into it
 * would otherwise be echoed verbatim. It is passed through, but any key that
 * looks like a credential is redacted first.
 *
 * This is the **second** application of that rule, not the only one:
 * `writeAudit` redacts before the document is created, so a row written by
 * this version of the code has nothing left to hide. Rows written by an older
 * one still do, which is why the pass survives here — and both sides share
 * `lib/redactSecrets.js` so they cannot disagree about what a secret is.
 */

import { redactSecrets } from "../lib/redactSecrets.js";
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

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toAuditDto(doc) {
  if (!doc) return null;
  const timestamp = iso(doc.timestamp) ?? iso(doc.createdAt);
  return {
    id: idOf(doc),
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
    details: redactSecrets(doc.details ?? {}),
    errorMsg: doc.errorMsg ?? null,
    timestamp,
    createdAt: timestamp,
  };
}

export const toAuditDtoList = (docs) => mapList(docs, toAuditDto);

export default { toAuditDto, toAuditDtoList, AUDIT_FIELDS, AUDIT_PROJECTION };
