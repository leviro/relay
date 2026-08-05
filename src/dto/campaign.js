/**
 * Campaign DTOs.
 *
 * A campaign's `recipients` array holds one sub-document per recipient and can
 * run to tens of thousands of entries, so the list DTO never touches it — only
 * the detail DTO does, and even then the recipient rows are trimmed.
 */

import {
  EDIT_WINDOW_MINUTES,
  minutesSince,
  parseMessageKey,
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
 * @param {object|null} recipient a Campaign.recipients sub-document
 * @param {number} index
 * @returns {object|null}
 */
export function toCampaignRecipientDto(recipient, index) {
  if (!recipient) return null;
  return {
    index,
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
 * How many delivered messages are still inside each of WhatsApp's windows.
 *
 * Counted over the whole recipients array rather than the rendered page: the
 * detail view paginates recipients, and "12 of 4000 can still be edited" has to
 * be true of the campaign, not of whichever 500 rows happen to be on screen.
 *
 * @param {object[]} recipients raw sub-documents
 */
function revisionCounts(recipients) {
  let editable = 0;
  let revocable = 0;
  let pending = 0;
  for (const recipient of recipients) {
    if (["pending", "queued"].includes(recipient?.status)) {
      pending++;
      continue;
    }
    if (recipient?.status !== "sent" || recipient.revokedAt) continue;
    if (!parseMessageKey(recipient.messageKey)) continue;
    const age = minutesSince(recipient.sentAt);
    if (age <= EDIT_WINDOW_MINUTES) editable++;
    if (age <= REVOKE_WINDOW_HOURS * 60) revocable++;
  }
  // `pending` is what makes a mid-send correction worth offering: those
  // recipients have not been messaged yet, so the fix costs them nothing.
  return { editable, revocable, pending };
}

/**
 * Detail view — the campaign plus its (optionally paginated) recipients.
 *
 * @param {object|null} doc
 * @param {{offset?: number, limit?: number}} [options]
 * @returns {object|null}
 */
export function toCampaignDetailDto(doc, { offset = 0, limit } = {}) {
  if (!doc) return null;
  const recipients = doc.recipients ?? [];
  const slice =
    limit === undefined ? recipients : recipients.slice(offset, offset + limit);
  return {
    ...toCampaignDto(doc),
    recipients: slice.map((recipient, i) =>
      toCampaignRecipientDto(recipient, offset + i),
    ),
    recipientOffset: offset,
    recipientTotal: recipients.length,
    revision: {
      ...revisionCounts(recipients),
      // A personalized campaign cannot take one replacement body — it would
      // overwrite every recipient's own rendering with the same string.
      personalized: recipients.some(
        (r) => r?.personalizedText || r?.personalizedCaption,
      ),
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
