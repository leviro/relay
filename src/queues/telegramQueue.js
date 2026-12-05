/**
 * Telegram send queue (BullMQ).
 *
 * Kept separate from the `messages` queue on purpose. That queue is throttled
 * for WhatsApp ban-safety — concurrency 1, a few messages a minute, and it
 * stalls whenever the Baileys socket is down. Telegram has none of those
 * constraints and no socket to lose, so sharing the queue would make Telegram
 * sends wait behind an offline WhatsApp session.
 *
 * Scheduling is a BullMQ `delay`, matching the WhatsApp side.
 */

import { Queue } from "bullmq";
import { redisConnection } from "../config/redis.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { getCorrelationId } from "../lib/requestContext.js";

const logger = createLogger("telegram-queue");

export const TELEGRAM_QUEUE_NAME = "telegram";

export const JobNames = {
  SEND_TEXT: "tg-send-text",
  SEND_MEDIA: "tg-send-media",
  SEND_INTERACTIVE: "tg-send-interactive",
  CAMPAIGN_BATCH: "campaign-batch",
};

/** Types whose payload lives in `record.interactive`, not in text or media. */
const INTERACTIVE_TYPES = ["poll", "buttons", "list"];

export const telegramQueue = new Queue(TELEGRAM_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: config.queue.maxRetries,
    backoff: { type: "telegram", delay: config.queue.retryDelayMs },
    removeOnComplete: { count: 500, age: 60 * 60 * 24 * 7 },
    removeOnFail: { count: 200, age: 60 * 60 * 24 * 30 },
  },
});

telegramQueue.on("error", (err) =>
  logger.error({ err }, "Telegram queue error"),
);

/**
 * Enqueue a persisted TelegramMessage record.
 *
 * The Mongo jobId doubles as the BullMQ job id, so the dashboard, the API and
 * the worker all name the same job — the same identity scheme the WhatsApp
 * queue uses.
 *
 * @param {object} record a TelegramMessage document
 * @returns {Promise<import("bullmq").Job>}
 */
export async function addTelegramJob(record) {
  const jobId = String(record.jobId);
  const scheduledTime = record.scheduleAt
    ? new Date(record.scheduleAt).getTime()
    : Date.now();
  const delay = Math.max(0, scheduledTime - Date.now());

  const type = record.type || "text";
  const name = INTERACTIVE_TYPES.includes(type)
    ? JobNames.SEND_INTERACTIVE
    : type === "text"
      ? JobNames.SEND_TEXT
      : JobNames.SEND_MEDIA;

  const requestId = getCorrelationId();
  return telegramQueue.add(
    name,
    {
      mongoJobId: jobId,
      chatId: String(record.chatId),
      identity: record.identity === "personal" ? "personal" : "bot",
      type,
      text: record.text || null,
      caption: record.caption || null,
      mediaPath: record.mediaPath || null,
      interactive: record.interactive || null,
      source: record.source || "dashboard",
      ...(requestId ? { requestId } : {}),
    },
    {
      delay,
      jobId,
      attempts: record.maxAttempts || config.queue.maxRetries,
    },
  );
}

/**
 * @param {string} jobId
 * @returns {Promise<boolean>} whether a job was removed
 * @throws when the job is currently being processed
 */
export async function removeTelegramJob(jobId) {
  const job = await telegramQueue.getJob(String(jobId));
  if (!job) return false;
  const state = await job.getState();
  if (state === "active") {
    throw new Error("Cannot modify a message while it is being sent");
  }
  await job.remove();
  return true;
}

/**
 * @param {string} jobId
 * @returns {Promise<object|null>}
 */
export async function inspectTelegramJob(jobId) {
  const job = await telegramQueue.getJob(String(jobId));
  if (!job) return null;
  return {
    state: await job.getState(),
    attemptsMade: job.attemptsMade,
    failedReason: job.failedReason,
    result: job.returnvalue,
  };
}

/**
 * Queue a batch of Telegram campaign recipient jobs — the same
 * `campaign-<id>-<index>` idempotent-jobId shape as the WhatsApp side's
 * `addCampaignBatch` in messageQueue.js, kept on this separate queue so
 * Telegram sends still don't wait behind WhatsApp's ban-safety throttle.
 *
 * @param {string} campaignId
 * @param {{jid: string, name: string|null, index: number, messageData: object|null}[]} recipients
 * @param {object} messageData `{ messageType, text, caption, mediaPaths }`
 * @param {number[]} delays per-recipient delay in ms, same length as recipients
 * @param {"bot"|"personal"} identity which connected Telegram identity sends
 */
export async function addTelegramCampaignBatch(
  campaignId,
  recipients,
  messageData,
  delays,
  identity,
) {
  if (!Array.isArray(delays) || delays.length !== recipients.length) {
    throw new Error("Campaign recipients and delays must have equal lengths");
  }
  const requestId = getCorrelationId();
  const jobs = recipients.map((r, i) => ({
    name: JobNames.CAMPAIGN_BATCH,
    data: {
      campaignId,
      recipientIndex: r.index,
      chatId: r.jid,
      name: r.name,
      identity,
      ...messageData,
      ...(r.messageData || {}),
      ...(requestId ? { requestId } : {}),
    },
    opts: {
      delay: Math.max(0, Number(delays[i]) || 0),
      jobId: `tg-campaign-${campaignId}-${r.index}`,
      attempts: 3,
      backoff: { type: "telegram", delay: 60_000 },
    },
  }));

  const added = await telegramQueue.addBulk(jobs);
  logger.info(
    `Queued ${added.length} Telegram campaign jobs for campaign ${campaignId}`,
  );
  return added;
}

export async function closeTelegramQueue() {
  await telegramQueue.close();
}

export default telegramQueue;
