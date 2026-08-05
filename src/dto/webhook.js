/**
 * Webhook DTOs.
 *
 * The one field this must never name is `secret`. It is the signing key: anyone
 * holding it can forge a delivery that the receiver's own verification will
 * accept. `secretHint` — four characters from each end — is what the UI needs
 * to answer "which secret is configured", and nothing more.
 */

import { idOf, iso, mapList, num, projection } from "./common.js";

export const WEBHOOK_FIELDS = [
  "name",
  "url",
  "events",
  "enabled",
  "description",
  "secretHint",
  "lastDeliveryAt",
  "lastStatus",
  "lastStatusCode",
  "lastError",
  "consecutiveFailures",
  "disabledReason",
  "deliveredCount",
  "failedCount",
  "createdBy",
  "createdAt",
  "updatedAt",
];

export const WEBHOOK_PROJECTION = projection(WEBHOOK_FIELDS);

/**
 * @param {object|null} doc a lean Webhook document
 * @returns {object|null}
 */
export function toWebhookDto(doc) {
  if (!doc) return null;
  return {
    id: idOf(doc),
    name: doc.name ?? "",
    url: doc.url ?? "",
    events: doc.events ?? [],
    enabled: Boolean(doc.enabled),
    description: doc.description ?? "",
    secretHint: doc.secretHint ?? "",
    hasSecret: Boolean(doc.secretHint),
    lastDeliveryAt: iso(doc.lastDeliveryAt),
    lastStatus: doc.lastStatus ?? "never",
    lastStatusCode: doc.lastStatusCode ?? null,
    lastError: doc.lastError ?? null,
    consecutiveFailures: num(doc.consecutiveFailures),
    disabledReason: doc.disabledReason ?? null,
    deliveredCount: num(doc.deliveredCount),
    failedCount: num(doc.failedCount),
    createdBy: doc.createdBy ?? null,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const toWebhookDtoList = (docs) => mapList(docs, toWebhookDto);

export default { toWebhookDto, toWebhookDtoList, WEBHOOK_PROJECTION };
