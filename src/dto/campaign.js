/**
 * Campaign DTOs.
 *
 * Recipients are their own collection now, so the detail DTO is handed the
 * page and the counts that were already queried rather than being given every
 * recipient and asked to slice. It stays a pure mapper — deciding *which* rows
 * to fetch belongs to `services/campaignRecipients.js`, which can do it with
 * an index.
 */

import {
  EDIT_WINDOW_MINUTES,
  REVOKE_WINDOW_HOURS,
} from "../lib/revisionWindows.js";
import { idOf, iso, mapList, num, projection } from "./common.js";

/** List view: everything except the recipients array. */
export const CAMPAIGN_LIST_FIELDS = [
  "name",
  "description",
  "platform",
  "telegramIdentity",
  "messageType",
  "text",
  "caption",
  "mediaPaths",
  "status",
  "source",
  "sourceId",
  "templateId",
  "templateVersion",
  "scheduledStartTime",
  "workingHoursOverride",
  "delayMinSeconds",
  "delayMaxSeconds",
  "totalRecipients",
  "sentCount",
  "failedCount",
  "createdBy",
  "createdAt",
  "updatedAt",
];

export const CAMPAIGN_LIST_PROJECTION = projection(CAMPAIGN_LIST_FIELDS);

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toCampaignDto(doc) {
  if (!doc) return null;
  const total = num(doc.totalRecipients);
  const sent = num(doc.sentCount);
  const failed = num(doc.failedCount);
  return {
    id: idOf(doc),
    name: doc.name ?? "",
    description: doc.description ?? "",
    platform: doc.platform ?? "whatsapp",
    telegramIdentity: doc.telegramIdentity ?? null,
    messageType: doc.messageType ?? "text",
    text: doc.text ?? null,
    caption: doc.caption ?? null,
    mediaCount: doc.mediaPaths?.length ?? 0,
    status: doc.status ?? "draft",
    source: doc.source ?? "manual",
    sourceId: doc.sourceId ?? null,
    templateId: doc.templateId ? String(doc.templateId) : null,
    templateVersion: doc.templateVersion ?? null,
    scheduledStartTime: iso(doc.scheduledStartTime),
    adjustedStartTime: iso(doc.workingHoursOverride?.adjustedStartTime),
    bypassWorkingHours: Boolean(doc.workingHoursOverride?.bypass),
    delayMinSeconds: num(doc.delayMinSeconds, 3),
    delayMaxSeconds: num(doc.delayMaxSeconds, 8),
    totalRecipients: total,
    sentCount: sent,
    failedCount: failed,
    progressPercent:
      total > 0 ? Math.round(((sent + failed) / total) * 100) : 0,
    createdBy: doc.createdBy ?? null,
    createdAt: iso(doc.createdAt),
    created_at: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

/**
 * @param {object|null} recipient a CampaignRecipient document
 * @returns {object|null}
 */
export function toCampaignRecipientDto(recipient) {
  if (!recipient) return null;
  return {
    index: num(recipient.index),
    jid: recipient.jid ?? null,
    name: recipient.name ?? null,
    status: recipient.status ?? "pending",
    error: recipient.error ?? null,
    sentAt: iso(recipient.sentAt),
    editedAt: iso(recipient.editedAt),
    revokedAt: iso(recipient.revokedAt),
  };
}

/**
 * Detail view — the campaign plus one page of its recipients.
 *
 * @param {object|null} doc
 * @param {object} [page]
 * @param {object[]} [page.recipients] the rows to render
 * @param {number} [page.recipientTotal] how many there are in total
 * @param {number} [page.offset] where the page starts
 * @param {{editable: number, revocable: number, pending: number}} [page.counts]
 *   counted over the whole campaign, not the page — "12 of 4,000 can still be
 *   edited" has to be true of the campaign rather than of whichever 500 rows
 *   are on screen
 * @returns {object|null}
 */
export function toCampaignDetailDto(
  doc,
  { recipients = [], recipientTotal = 0, offset = 0, counts = {} } = {},
) {
  if (!doc) return null;
  return {
    ...toCampaignDto(doc),
    recipients: recipients.map(toCampaignRecipientDto),
    recipientOffset: offset,
    recipientTotal,
    revision: {
      editable: num(counts.editable),
      revocable: num(counts.revocable),
      // `pending` is what makes a mid-send correction worth offering: those
      // recipients have not been messaged yet, so the fix costs them nothing.
      pending: num(counts.pending),
      // A personalized campaign cannot take one replacement body — it would
      // overwrite every recipient's own rendering with the same string. Stored
      // on the campaign rather than derived, since deriving it meant reading
      // every recipient.
      personalized: Boolean(doc.personalized),
      editWindowMinutes: EDIT_WINDOW_MINUTES,
      revokeWindowHours: REVOKE_WINDOW_HOURS,
    },
  };
}

export const toCampaignDtoList = (docs) => mapList(docs, toCampaignDto);

export default {
  toCampaignDto,
  toCampaignDtoList,
  toCampaignDetailDto,
  toCampaignRecipientDto,
};
