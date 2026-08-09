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
import { cleanupFiles } from "../lib/fileCleanup.js";
import { createLogger } from "../lib/logger.js";
import { TelegramMessage } from "../models/TelegramMessage.js";
import { addTelegramJob, removeTelegramJob } from "../queues/telegramQueue.js";
import { labelForChat } from "./telegramDirectory.js";

const logger = createLogger("telegram-messages");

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
    { jobId: String(jobId) },
    {
      $set: {
        status: TelegramJobStatus.COMPLETED,
        lastError: null,
        processedAt: new Date(),
        ...(result?.messageId ? { telegramMessageId: result.messageId } : {}),
      },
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
  const record = await TelegramMessage.findOneAndUpdate(
    { jobId: String(jobId) },
    willRetry
      ? { $set: update, $unset: { processedAt: "" } }
      : { $set: { ...update, processedAt: new Date() } },
    { returnDocument: "after", lean: true },
  );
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
