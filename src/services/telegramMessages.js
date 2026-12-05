/**
 * Telegram send/scheduling service.
 *
 * The MongoDB record is the dashboard's view; BullMQ is the execution engine.
 * Same split as the WhatsApp queue, and the same job identity.
 */

import { v4 as uuidv4 } from "uuid";
import {
  TELEGRAM_MESSAGE_PROJECTION,
  toTelegramMessageDto,
  toTelegramMessageDtoList,
} from "../dto/index.js";
import { config } from "../lib/config.js";
import { optionalDate, requireDate } from "../lib/dates.js";
import {
  contentGap,
  INTERACTIVE_TYPES,
  MEDIA_TYPES,
  typeRefusal,
} from "../lib/editableTypes.js";
import { cleanupFiles } from "../lib/fileCleanup.js";
import {
  interactivePreviewText,
  normalizeInteractivePayload,
} from "../lib/interactiveMessage.js";
import { createLogger } from "../lib/logger.js";
import { EDITABLE_QUEUED } from "../lib/revisionWindows.js";
import { checkTelegramInteractive } from "../lib/telegramInteractive.js";
import { TelegramMessage } from "../models/TelegramMessage.js";
import { addTelegramJob, removeTelegramJob } from "../queues/telegramQueue.js";
import { CLEAR_LEASE, failedJobTransition } from "./deliveryLease.js";
import { labelForChat } from "./telegramDirectory.js";

const logger = createLogger("telegram-messages");

/**
 * How each rule is worded when Telegram refuses a retype.
 *
 * `editableTypes.js` answers with a key rather than a sentence so the DTO can
 * hand the same verdict to the client's catalogue; this is the API's wording.
 * The WhatsApp keys cannot arrive here — a Telegram destination is never a
 * channel or a status update — so only the reachable ones are spelled out.
 */
const TELEGRAM_TYPE_REFUSALS = {
  telegram: (type) => `Telegram cannot send a ${type} message`,
  telegramPersonal: (type) =>
    `The Telegram personal account cannot send a ${type} message — send it from the bot`,
  unknown: (type) => `${type} is not a message type this app can send`,
  channel: (type) => `That chat cannot carry a ${type} message`,
  status: (type) => `That chat cannot carry a ${type} message`,
};

/** Which half of the content the request left out. */
const TELEGRAM_CONTENT_GAPS = {
  text: () => "Replacement text is required",
  media: (type) => `A ${type} message needs a file`,
  album: () => "Telegram cannot send an album",
  interactive: (type) => `A ${type} needs its own editor, not a text box`,
};

export const TelegramJobStatus = {
  PENDING: "pending",
  SCHEDULED: "scheduled",
  PROCESSING: "processing",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELLED: "cancelled",
};

/**
 * Queue (or schedule) a Telegram message.
 *
 * @param {object} params
 * @param {string} params.chatId
 * @param {"bot"|"personal"} [params.identity] which connected Telegram
 *   identity sends this; defaults to the bot
 * @param {string} [params.type]
 * @param {string} [params.text] canonical markdown — rendered at send time
 * @param {string} [params.caption] canonical markdown
 * @param {string} [params.mediaPath]
 * @param {unknown} [params.scheduleAt]
 * @param {string} [params.source]
 * @param {string} [params.mirroredFromJid]
 * @param {string} [params.mirroredFromJobId]
 * @returns {Promise<object>} the message DTO
 */
export async function addTelegramMessage({
  chatId,
  identity = "bot",
  type = "text",
  text = null,
  caption = null,
  mediaPath = null,
  galleryItemIds = [],
  interactive = null,
  scheduleAt = null,
  source = "dashboard",
  mirroredFromJid = null,
  mirroredFromJobId = null,
}) {
  if (!chatId) throw new Error("A Telegram chat is required");

  const isInteractive = ["poll", "buttons", "list"].includes(type);
  if (isInteractive && !interactive) {
    throw new Error(`A ${type} message needs its payload`);
  }
  if (!isInteractive) {
    if (type === "text" && !text) throw new Error("Message text is required");
    if (type !== "text" && !mediaPath)
      throw new Error("A media file is required");
  }

  const normalizedScheduleAt = optionalDate(scheduleAt, "schedule time");
  const jobId = uuidv4();

  const normalizedIdentity = identity === "personal" ? "personal" : "bot";
  const doc = await TelegramMessage.create({
    jobId,
    chatId: String(chatId),
    chatLabel: await labelForChat(chatId, normalizedIdentity),
    identity: normalizedIdentity,
    type,
    galleryItemIds,
    text,
    caption,
    mediaPath,
    interactive,
    scheduleAt: normalizedScheduleAt,
    status: normalizedScheduleAt
      ? TelegramJobStatus.SCHEDULED
      : TelegramJobStatus.PENDING,
    maxAttempts: config.queue?.maxRetries ?? 5,
    source,
    mirroredFromJid,
    mirroredFromJobId,
  });

  const record = doc.toObject();
  try {
    await addTelegramJob(record);
  } catch (error) {
    // The record exists but nothing will ever run it — mark it failed rather
    // than leaving a job that looks pending forever.
    await TelegramMessage.updateOne(
      { jobId },
      {
        $set: {
          status: TelegramJobStatus.FAILED,
          lastError: `Queue handoff failed: ${error.message}`,
          processedAt: new Date(),
        },
      },
    );
    throw error;
  }

  logger.info(
    { jobId, chatId: String(chatId), type, identity: normalizedIdentity },
    "Telegram message queued",
  );
  return toTelegramMessageDto(record);
}

/**
 * @param {{status?: string, chatId?: string, limit?: number, offset?: number}} [options]
 * @returns {Promise<{messages: object[], total: number}>}
 */
export async function listTelegramMessages({
  status,
  chatId,
  limit = 50,
  offset = 0,
} = {}) {
  const filter = {};
  if (status && status !== "all") filter.status = status;
  if (chatId) filter.chatId = String(chatId);

  const [docs, total] = await Promise.all([
    TelegramMessage.find(filter, TELEGRAM_MESSAGE_PROJECTION)
      .sort({ createdAt: -1 })
      .skip(offset)
      .limit(limit)
      .lean(),
    TelegramMessage.countDocuments(filter),
  ]);
  return { messages: toTelegramMessageDtoList(docs), total };
}

/**
 * @param {string} jobId
 * @returns {Promise<object|null>}
 */
export async function getTelegramMessage(jobId) {
  const doc = await TelegramMessage.findOne(
    { jobId },
    TELEGRAM_MESSAGE_PROJECTION,
  ).lean();
  return toTelegramMessageDto(doc);
}

/**
 * @param {string} jobId
 * @returns {Promise<boolean>}
 * @throws when the message is already sent or in flight
 */
export async function cancelTelegramMessage(jobId) {
  const record = await TelegramMessage.findOne({ jobId }).lean();
  if (!record) throw new Error("Message not found");
  if (
    [TelegramJobStatus.PROCESSING, TelegramJobStatus.COMPLETED].includes(
      record.status,
    )
  ) {
    throw new Error(`Cannot cancel a ${record.status} message`);
  }

  await removeTelegramJob(jobId);
  await TelegramMessage.updateOne(
    { jobId },
    {
      $set: {
        status: TelegramJobStatus.CANCELLED,
        processedAt: new Date(),
      },
    },
  );
  cleanupFiles([record.mediaPath].filter(Boolean));
  return true;
}

/**
 * @param {string} jobId
 * @param {unknown} newScheduleAt
 * @returns {Promise<object>}
 */
export async function rescheduleTelegramMessage(jobId, newScheduleAt) {
  const record = await TelegramMessage.findOne({ jobId }).lean();
  if (!record) throw new Error("Message not found");
  if (
    [TelegramJobStatus.PROCESSING, TelegramJobStatus.COMPLETED].includes(
      record.status,
    )
  ) {
    throw new Error(`Cannot reschedule a ${record.status} message`);
  }

  const scheduleAt = requireDate(newScheduleAt, "schedule time");
  await removeTelegramJob(jobId);
  const updated = {
    ...record,
    scheduleAt,
    status: TelegramJobStatus.SCHEDULED,
  };
  await addTelegramJob(updated);
  await TelegramMessage.updateOne(
    { jobId },
    {
      $set: {
        scheduleAt,
        status: TelegramJobStatus.SCHEDULED,
        lastError: null,
      },
      $unset: { processedAt: "" },
    },
  );
  return toTelegramMessageDto(updated);
}

/**
 * Rewrite a queued Telegram message — its words, its files, and its type.
 *
 * **Queued only, and that is not a simplification.** The Bot API can edit a
 * delivered message, but this app has never stored the `message_id` the send
 * returned, so there is nothing to address; MTProto is the same. Once it has
 * gone it is gone, which is what the DTO reports as `editBlockedReason:
 * "type"` — permanent, rather than a window that has closed.
 *
 * The WhatsApp twin is `editJobMessage` and the two deliberately do not share
 * an implementation: they read different collections, feed different queues,
 * and refuse different types. What they *do* share is `editableTypes.js`, so
 * the one thing that must not drift — which types a destination accepts —
 * has a single answer.
 *
 * @param {string} jobId
 * @param {{text?: string, caption?: string, interactive?: object,
 *   type?: string, mediaPaths?: string[]}} [content]
 * @returns {Promise<{mode: "queued", job: object, previous: object}>}
 */
export async function editTelegramMessage(
  jobId,
  { text, caption, interactive, type, mediaPaths } = {},
) {
  const record = await TelegramMessage.findOne({ jobId }).lean();
  if (!record) throw new Error("Message not found");
  if (!EDITABLE_QUEUED.includes(record.status)) {
    throw new Error(`Cannot edit a ${record.status} message`);
  }

  const nextType = type ?? record.type ?? "text";
  const retyping = nextType !== record.type;

  // The identity is the whole reason this cannot reuse the WhatsApp rules: the
  // personal account has no voice notes and no keyboards, because MTProto is
  // not the Bot API with a different token.
  const refusal = typeRefusal(nextType, {
    platform: "telegram",
    identity: record.identity || "bot",
  });
  if (refusal) throw new Error(TELEGRAM_TYPE_REFUSALS[refusal](nextType));

  const wantsInteractive = INTERACTIVE_TYPES.includes(nextType);
  const carriesMedia = MEDIA_TYPES.includes(nextType);
  const nextMedia = mediaPaths ?? (record.mediaPath ? [record.mediaPath] : []);
  // Hoisted, so the shape `contentGap` checks is the shape that gets stored.
  // Written out twice, the two can be edited apart and then disagree.
  const payload = wantsInteractive
    ? (interactive ?? (record.type === nextType ? record.interactive : null))
    : null;

  /**
   * The new words, taken from **whichever field the request actually sent**.
   *
   * Reading only the one that matches `nextType` looks tidier and silently
   * discards the edit: `PATCH {text}` against a queued photo passed the
   * controller's emptiness guard, fell through this expression to the stored
   * caption, and answered 200 "Message updated" having changed nothing. The
   * WhatsApp twin stores it, so the two endpoints disagreed about the same
   * request.
   */
  const body = wantsInteractive
    ? undefined
    : ((nextType === "text" ? (text ?? caption) : (caption ?? text)) ??
      (record.type === "text" ? record.text : record.caption) ??
      "");

  const gap = contentGap(nextType, {
    text: body,
    mediaPaths: carriesMedia ? nextMedia : [],
    interactive: wantsInteractive ? payload : undefined,
  });
  if (gap) throw new Error(TELEGRAM_CONTENT_GAPS[gap](nextType));

  const update = { type: nextType };
  if (wantsInteractive) {
    update.interactive = normalizeInteractivePayload(nextType, payload);
    // The Telegram-specific check the compose path applies to every payload
    // bound for this platform, and which the WhatsApp normalizer above cannot
    // make: one `reply_markup` per message, so quick replies and call-to-action
    // buttons cannot be combined. Without it the edit is accepted, the job
    // burns all five retries at the scheduled time, and the failure arrives
    // with nobody watching.
    // Note the shape: `{ok, reason}`, not a string. Testing the return value
    // for truthiness refuses every payload with "[object Object]".
    const verdict = checkTelegramInteractive(nextType, update.interactive);
    if (!verdict.ok) throw new Error(verdict.reason);
    update.text = interactivePreviewText(nextType, update.interactive);
    update.caption = null;
  } else {
    update.interactive = null;
    // The body goes in whichever field the new shape reads, and null in the
    // other — the same rule as the WhatsApp path, and for the same reason: a
    // poll's `text` is a rendering of its question, and left behind it is sent
    // as the caption of whatever the message became.
    update.text = nextType === "text" ? body : null;
    update.caption = nextType === "text" ? null : body;
  }
  if (mediaPaths !== undefined || retyping) {
    /**
     * Null unless the new type actually carries a file.
     *
     * Falling back to the stored path on every retype left a text message
     * holding a `mediaPath`: `hasMedia` then reported true, `/api/media/job`
     * served the orphan, and a later retype back to `image` passed the content
     * check on that same path and re-sent a file the operator never chose.
     */
    update.mediaPath = carriesMedia ? (nextMedia[0] ?? null) : null;
    // The gallery ids describe files this message no longer sends — because
    // they were replaced, or because its type stopped carrying any.
    if (mediaPaths !== undefined || !carriesMedia) update.galleryItemIds = [];
  }

  /**
   * The queue first, then MongoDB, then the queue again — which is the
   * opposite of the WhatsApp path and deliberately so.
   *
   * `removeTelegramJob` **refuses** while the job is active, and that refusal
   * has to happen before anything is written: with the record rewritten first,
   * a message the worker had just picked up would be sent with the old content
   * while the dashboard showed the new, and the controller's cleanup would
   * then delete the file the record now points at. Removing first means a
   * refusal changes nothing at all.
   */
  await removeTelegramJob(jobId);

  let updated;
  try {
    updated = await TelegramMessage.findOneAndUpdate(
      { jobId, status: { $in: EDITABLE_QUEUED } },
      { $set: update },
      { returnDocument: "after" },
    ).lean();
  } catch (error) {
    // The write failed after the job was already removed. Put the original
    // back before reporting, or the message stays `scheduled` for ever with
    // nothing in BullMQ to run it and nothing that reconciles the difference.
    await addTelegramJob(record).catch(() => {});
    throw error;
  }
  if (!updated) {
    // Same restoration for the lost race: the row moved out from under us
    // between the two calls.
    await addTelegramJob(record).catch(() => {});
    throw new Error("The message started sending before it could be edited");
  }

  try {
    await addTelegramJob(updated);
  } catch (error) {
    // The record is edited and nothing will ever run it. Nothing recovers this
    // on its own — `reconcileBullMessageJobs` walks `MessageQueue` only — so
    // it is marked failed rather than left looking scheduled forever, which is
    // exactly what `addTelegramMessage` does with the same failure.
    await TelegramMessage.updateOne(
      { jobId },
      {
        $set: {
          status: TelegramJobStatus.FAILED,
          lastError: `Queue handoff failed: ${error.message}`,
          processedAt: new Date(),
        },
      },
    );
    throw error;
  }

  logger.info({ jobId }, "Queued Telegram message rewritten before sending");
  return { mode: "queued", job: updated, previous: record };
}

/**
 * @param {string} jobId
 * @param {number} attempts
 * @returns {Promise<void>}
 */
export async function markTelegramJobActive(jobId, attempts) {
  await TelegramMessage.updateOne(
    { jobId: String(jobId) },
    {
      $set: {
        status: TelegramJobStatus.PROCESSING,
        attempts: Math.max(1, Number(attempts) || 1),
        lastError: null,
      },
      $unset: { processedAt: "" },
    },
  );
}

/**
 * @param {string} jobId
 * @param {{messageId?: number}} [result]
 * @returns {Promise<object|null>}
 */
export async function markTelegramJobCompleted(jobId, result = {}) {
  const record = await TelegramMessage.findOneAndUpdate(
    { jobId: String(jobId), status: { $ne: TelegramJobStatus.CANCELLED } },
    {
      $set: {
        status: TelegramJobStatus.COMPLETED,
        lastError: null,
        processedAt: new Date(),
        ...(result?.messageId ? { telegramMessageId: result.messageId } : {}),
      },
      $unset: CLEAR_LEASE,
    },
    { returnDocument: "after", lean: true },
  );
  if (record?.mediaPath) cleanupFiles([record.mediaPath]);
  return record;
}

/**
 * @param {string} jobId
 * @param {Error|string} error
 * @param {number} attempts
 * @param {boolean} willRetry
 * @returns {Promise<object|null>}
 */
export async function markTelegramJobFailed(jobId, error, attempts, willRetry) {
  const update = {
    status: willRetry ? TelegramJobStatus.PENDING : TelegramJobStatus.FAILED,
    attempts: Math.max(1, Number(attempts) || 1),
    lastError: error?.message || String(error || "Telegram send failed"),
  };
  const { filter, mutation } = failedJobTransition(jobId, update, willRetry);
  const record = await TelegramMessage.findOneAndUpdate(filter, mutation, {
    returnDocument: "after",
    lean: true,
  });
  // Media is only released once no further attempt will use it.
  if (!willRetry && record?.mediaPath) cleanupFiles([record.mediaPath]);
  return record;
}

/**
 * @returns {Promise<Record<string, number>>} counts by status
 */
export async function getTelegramStats() {
  const result = await TelegramMessage.aggregate([
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const stats = {
    total: 0,
    pending: 0,
    scheduled: 0,
    processing: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  for (const row of result) {
    stats[row._id] = row.count;
    stats.total += row.count;
  }
  return stats;
}

export default {
  addTelegramMessage,
  listTelegramMessages,
  getTelegramMessage,
  cancelTelegramMessage,
  rescheduleTelegramMessage,
  markTelegramJobActive,
  markTelegramJobCompleted,
  markTelegramJobFailed,
  getTelegramStats,
  TelegramJobStatus,
};
