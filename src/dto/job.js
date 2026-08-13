/**
 * MessageQueue DTOs.
 *
 * The SPA reads queue rows in snake_case (a leftover from an earlier schema),
 * so each DTO carries both spellings. What it never carries is the raw WhatsApp
 * `messageKey` — the UI only needs to know whether one exists — or `__v`.
 */

import {
  allowedTypesFor,
  INTERACTIVE_TYPES as INTERACTIVE_JOB_TYPES,
} from "../lib/editableTypes.js";
import {
  EDITABLE_QUEUED,
  revisionCapabilities,
} from "../lib/revisionWindows.js";
import { idOf, iso, mapList, num, projection } from "./common.js";
import { TELEGRAM_MESSAGE_FIELDS } from "./telegram.js";

/** Fields a queue row needs to render. */
export const JOB_FIELDS = [
  "jobId",
  "jid",
  "type",
  "text",
  "caption",
  "mediaPath",
  "mediaPaths",
  "mediaUrl",
  "galleryItemIds",
  "interactive",
  "scheduleAt",
  "attempts",
  "maxAttempts",
  "status",
  "lastError",
  "recurrence",
  "recurrenceAnchor",
  "seriesId",
  "parentJobId",
  "ptt",
  "source",
  "messageKey",
  "editedAt",
  "revokedAt",
  "statusDeleted",
  "statusDeletedAt",
  "processedAt",
  "createdAt",
  "updatedAt",
];

export const JOB_PROJECTION = projection(JOB_FIELDS);

/**
 * A trimmed projection for the calendar and "upcoming" widgets, which render a
 * title and a time and never touch media paths or error text.
 */
export const JOB_SUMMARY_FIELDS = [
  "jobId",
  "jid",
  "type",
  "text",
  "caption",
  "mediaPath",
  "scheduleAt",
  "status",
  "recurrence",
  "recurrenceAnchor",
  "seriesId",
  "source",
  "createdAt",
];

export const JOB_SUMMARY_PROJECTION = projection(JOB_SUMMARY_FIELDS);

/**
 * The revision verdict, plus what the message could be turned into.
 *
 * A queued message has not been sent, so its *kind* can change as freely as
 * its words — and the dialog needs to know which kinds, because the answer
 * depends on the destination it is already addressed to. A delivered one
 * cannot: WhatsApp's edit replaces the body text of a message on someone's
 * phone, and there is no operation that turns a delivered photo into a video.
 *
 * Computed here for the same reason the windows are: the row offers exactly
 * what the endpoint would accept, rather than the client keeping a second copy
 * of the rules that drifts.
 *
 * @param {object} capabilities from `revisionCapabilities`
 * @param {object} doc the lean document
 * @param {"whatsapp"|"telegram"} platform
 */
function withRetype(capabilities, doc, platform) {
  return {
    ...capabilities,
    canRetype: capabilities.queued,
    allowedTypes: capabilities.queued ? allowedTypesFor(doc, platform) : [],
  };
}

/**
 * @param {object|null} doc a lean MessageQueue document
 * @param {{recipientName?: string|null, recipientPhone?: string|null}} [extra]
 * @returns {object|null}
 */

export function toJobDto(doc, extra = {}) {
  if (!doc) return null;

  const scheduleAt = iso(doc.scheduleAt);
  const createdAt = iso(doc.createdAt);

  return {
    id: idOf(doc),
    jobId: doc.jobId ?? null,
    job_id: doc.jobId ?? null,
    platform: "whatsapp",
    jid: doc.jid ?? null,
    type: doc.type ?? "text",
    text: doc.text ?? null,
    caption: doc.caption ?? null,
    mediaPath: doc.mediaPath ?? null,
    media_path: doc.mediaPath ?? null,
    mediaPaths: doc.mediaPaths ?? [],
    media_paths: doc.mediaPaths ?? [],
    mediaUrl: doc.mediaUrl ?? null,
    media_url: doc.mediaUrl ?? null,
    // Gallery originals outlive the send, so these ids stay resolvable after
    // the queue has deleted the copy it actually sent.
    galleryItemIds: doc.galleryItemIds ?? [],
    gallery_item_ids: doc.galleryItemIds ?? [],
    // The normalized poll / buttons / list payload. Needed so the queue's edit
    // dialog can reopen the builder on what was actually queued rather than on
    // a blank form.
    interactive: doc.interactive ?? null,
    scheduleAt,
    schedule_at: scheduleAt,
    attempts: num(doc.attempts),
    maxAttempts: num(doc.maxAttempts, 5),
    max_attempts: num(doc.maxAttempts, 5),
    status: doc.status ?? "pending",
    lastError: doc.lastError ?? null,
    last_error: doc.lastError ?? null,
    recurrence: doc.recurrence ?? null,
    // The send after this one. Attached by the scheduler for recurring rows so
    // "Weekly" can be shown as a date rather than as a promise.
    nextOccurrenceAt: iso(doc.nextOccurrenceAt),
    recurrenceAnchor: iso(doc.recurrenceAnchor),
    recurrence_anchor: iso(doc.recurrenceAnchor),
    seriesId: doc.seriesId ?? null,
    series_id: doc.seriesId ?? null,
    parentJobId: doc.parentJobId ?? null,
    parent_job_id: doc.parentJobId ?? null,
    ptt: Boolean(doc.ptt),
    source: doc.source ?? "dashboard",
    // The key itself stays server-side; the UI only gates the
    // "delete status" action on its presence.
    hasMessageKey: Boolean(doc.messageKey),
    message_key: Boolean(doc.messageKey),
    editedAt: iso(doc.editedAt),
    edited_at: iso(doc.editedAt),
    revokedAt: iso(doc.revokedAt),
    revoked_at: iso(doc.revokedAt),
    // Computed here rather than in the client so the row offers exactly what
    // the server would accept. Both windows are wall-clock, so a row that has
    // been on screen a while can go stale — the endpoint re-checks.
    revision: withRetype(revisionCapabilities(doc), doc, "whatsapp"),
    statusDeleted: Boolean(doc.statusDeleted),
    status_deleted: Boolean(doc.statusDeleted),
    statusDeletedAt: iso(doc.statusDeletedAt),
    status_deleted_at: iso(doc.statusDeletedAt),
    processedAt: iso(doc.processedAt),
    processed_at: iso(doc.processedAt),
    createdAt,
    created_at: createdAt,
    updatedAt: iso(doc.updatedAt),
    updated_at: iso(doc.updatedAt),
    projected: Boolean(doc.projected),
    recipientName: extra.recipientName ?? doc.recipientName ?? null,
    recipient_name: extra.recipientName ?? doc.recipientName ?? null,
    recipientPhone: extra.recipientPhone ?? doc.recipientPhone ?? null,
    recipient_phone: extra.recipientPhone ?? doc.recipientPhone ?? null,
  };
}

/**
 * @param {object[]} docs
 * @param {Map<string, string>} [names] jid → display name
 * @param {(jid: string) => string|null} [phoneOf]
 * @returns {object[]}
 */
export function toJobDtoList(docs, names, phoneOf) {
  return mapList(docs, (doc) =>
    toJobDto(doc, {
      recipientName: names?.get(doc.jid) ?? null,
      recipientPhone: phoneOf ? phoneOf(doc.jid) : null,
    }),
  );
}

/**
 * Reshapes a lean `TelegramMessage` document into the same dual-spelling row
 * shape `toJobDto` produces, plus a `platform` tag, so the Queue page can
 * render WhatsApp and Telegram jobs in one table. Fields that only make
 * sense for WhatsApp (recurrence, ptt, statusDeleted, ...) default to their
 * WhatsApp "not applicable" value rather than being omitted, since `JobRow`
 * already treats those as optional.
 *
 * @param {object|null} doc a lean TelegramMessage document
 * @returns {object|null}
 */
/**
 * The Telegram fields the **job** row needs, which are more than the Telegram
 * *message* row needs.
 *
 * `TELEGRAM_MESSAGE_PROJECTION` feeds `toTelegramMessageDto`, which renders
 * neither the interactive payload nor the gallery ids — widening it to serve
 * this mapper would pull a full poll payload per row on every fifty-row page
 * that nothing then reads. Same arrangement as `JOB_FIELDS` and
 * `JOB_SUMMARY_FIELDS` above.
 */
export const TELEGRAM_JOB_PROJECTION = projection([
  ...TELEGRAM_MESSAGE_FIELDS,
  // So the edit dialog reopens the builder on what was actually queued.
  "interactive",
  "galleryItemIds",
]);

export function toTelegramJobDto(doc) {
  if (!doc) return null;

  const scheduleAt = iso(doc.scheduleAt);
  const createdAt = iso(doc.createdAt);
  const recipientName = doc.chatLabel || String(doc.chatId ?? "");

  return {
    id: idOf(doc),
    jobId: doc.jobId ?? null,
    job_id: doc.jobId ?? null,
    platform: "telegram",
    jid: doc.chatId ? String(doc.chatId) : null,
    type: doc.type ?? "text",
    text: doc.text ?? null,
    caption: doc.caption ?? null,
    mediaPath: doc.mediaPath ?? null,
    media_path: doc.mediaPath ?? null,
    mediaPaths: [],
    media_paths: [],
    mediaUrl: null,
    media_url: null,
    galleryItemIds: doc.galleryItemIds ?? [],
    gallery_item_ids: doc.galleryItemIds ?? [],
    // The normalized poll / buttons / list payload, so the edit dialog can
    // reopen the builder on what was actually queued. Omitting it while
    // reporting `editKind: "interactive"` gives the operator a blank builder
    // and a Save that refuses — on a message they only wanted to reschedule.
    interactive: doc.interactive ?? null,
    scheduleAt,
    schedule_at: scheduleAt,
    attempts: num(doc.attempts),
    maxAttempts: num(doc.maxAttempts, 5),
    max_attempts: num(doc.maxAttempts, 5),
    status: doc.status ?? "pending",
    lastError: doc.lastError ?? null,
    last_error: doc.lastError ?? null,
    recurrence: null,
    nextOccurrenceAt: null,
    recurrenceAnchor: null,
    recurrence_anchor: null,
    seriesId: null,
    series_id: null,
    parentJobId: null,
    parent_job_id: null,
    ptt: false,
    source: doc.source ?? "dashboard",
    hasMessageKey: false,
    message_key: false,
    editedAt: null,
    edited_at: null,
    revokedAt: null,
    revoked_at: null,
    // A **queued** Telegram message can be rewritten and retyped, through
    // `PATCH /api/telegram/messages/:jobId` — nothing has been sent, so the
    // record is rewritten and the BullMQ job replaced, exactly as the WhatsApp
    // path does.
    //
    // A delivered one cannot, and that is not a gap this app can close: the
    // Bot API has an edit call, but the `message_id` it needs was never stored,
    // so there is nothing to address. `canRevoke` is false for the same reason.
    // Which types are on offer depends on the identity — the personal account
    // has no voice notes and no keyboards, because MTProto is not the Bot API
    // with a different token.
    revision: withRetype(
      {
        canEdit: EDITABLE_QUEUED.includes(doc.status),
        canRevoke: false,
        queued: EDITABLE_QUEUED.includes(doc.status),
        // Null unless the dialog can actually open, matching
        // `revisionWindows.blocked()`.
        editKind: EDITABLE_QUEUED.includes(doc.status)
          ? INTERACTIVE_JOB_TYPES.includes(doc.type)
            ? "interactive"
            : "text"
          : null,
        // A reason only where there is one to give. "type" says *this kind of
        // message* can never be edited, which is true of a delivered Telegram
        // message — its `message_id` was never stored — and false of a
        // cancelled or failed one, where the obstacle is the status. Naming
        // the type there would have a cancelled text message assert that text
        // cannot be edited, which the WhatsApp side avoids by answering null.
        editBlockedReason: doc.status === "completed" ? "type" : null,
      },
      doc,
      "telegram",
    ),
    statusDeleted: false,
    status_deleted: false,
    statusDeletedAt: null,
    status_deleted_at: null,
    processedAt: iso(doc.processedAt),
    processed_at: iso(doc.processedAt),
    createdAt,
    created_at: createdAt,
    updatedAt: iso(doc.updatedAt),
    updated_at: iso(doc.updatedAt),
    projected: false,
    recipientName,
    recipient_name: recipientName,
    recipientPhone: null,
    recipient_phone: null,
  };
}

export const toTelegramJobDtoList = (docs) => mapList(docs, toTelegramJobDto);

/** Campaign lifecycle → the job statuses the queue views already understand. */
const CAMPAIGN_STATUS = {
  draft: "pending",
  queued: "pending",
  running: "processing",
  paused: "pending",
  done: "completed",
  failed: "failed",
};

export const CAMPAIGN_JOB_FIELDS = [
  "name",
  "platform",
  "messageType",
  "text",
  "caption",
  "status",
  "scheduledStartTime",
  "totalRecipients",
  "sentCount",
  "failedCount",
  "source",
  "createdAt",
  "updatedAt",
];

export const CAMPAIGN_JOB_PROJECTION = projection(CAMPAIGN_JOB_FIELDS);

/**
 * A campaign, shaped like a job row.
 *
 * Campaign sends never created MessageQueue documents — they go straight into
 * BullMQ as `campaign-batch` jobs — so the Queue, Scheduled and dashboard
 * views, which all read MessageQueue, showed nothing at all for them. That
 * reads as "my campaign vanished".
 *
 * **One row per campaign, not one per recipient**, for the same reason a
 * recurring schedule is one row: projecting a 5,000-recipient campaign into
 * the queue would bury every other message on the page, and the per-recipient
 * state already has a home on the campaign's own screen.
 *
 * @param {object|null} doc a lean Campaign document
 * @returns {object|null}
 */
export function toCampaignJobDto(doc) {
  if (!doc) return null;
  const scheduleAt = iso(doc.scheduledStartTime);
  const createdAt = iso(doc.createdAt);
  const total = num(doc.totalRecipients);
  const sent = num(doc.sentCount);
  const failed = num(doc.failedCount);
  const id = idOf(doc);

  return {
    id,
    jobId: id,
    job_id: id,
    platform: doc.platform === "telegram" ? "telegram" : "whatsapp",
    // Marks the row as a campaign so the table can link to it and offer the
    // campaign's verbs rather than a single message's.
    campaign: true,
    campaignId: id,
    totalRecipients: total,
    sentCount: sent,
    failedCount: failed,
    jid: null,
    type: doc.messageType ?? "text",
    text: doc.text ?? null,
    caption: doc.caption ?? null,
    mediaPath: null,
    media_path: null,
    mediaPaths: [],
    media_paths: [],
    mediaUrl: null,
    media_url: null,
    galleryItemIds: [],
    gallery_item_ids: [],
    interactive: null,
    scheduleAt,
    schedule_at: scheduleAt,
    // "How much of it is done", in the shape the row already renders.
    attempts: sent + failed,
    maxAttempts: total,
    max_attempts: total,
    status: CAMPAIGN_STATUS[doc.status] ?? "pending",
    lastError: null,
    last_error: null,
    recurrence: null,
    nextOccurrenceAt: null,
    recurrenceAnchor: null,
    recurrence_anchor: null,
    seriesId: null,
    series_id: null,
    parentJobId: null,
    parent_job_id: null,
    ptt: false,
    source: doc.source === "api" ? "api" : "campaign",
    hasMessageKey: false,
    message_key: false,
    editedAt: null,
    edited_at: null,
    revokedAt: null,
    revoked_at: null,
    // The campaign page owns editing and recalling a campaign; a queue row
    // offering a per-message edit would address the wrong thing entirely.
    revision: {
      canEdit: false,
      canRevoke: false,
      queued: false,
      editKind: null,
    },
    statusDeleted: false,
    status_deleted: false,
    statusDeletedAt: null,
    status_deleted_at: null,
    processedAt: null,
    processed_at: null,
    createdAt,
    created_at: createdAt,
    updatedAt: iso(doc.updatedAt),
    updated_at: iso(doc.updatedAt),
    projected: false,
    recipientName: doc.name ?? "",
    recipient_name: doc.name ?? "",
    recipientPhone: null,
    recipient_phone: null,
  };
}

export const toCampaignJobDtoList = (docs) => mapList(docs, toCampaignJobDto);

export default {
  toJobDto,
  toJobDtoList,
  toCampaignJobDto,
  toCampaignJobDtoList,
  toTelegramJobDto,
  toTelegramJobDtoList,
  JOB_FIELDS,
  JOB_PROJECTION,
};
