/**
 * Message Queue (BullMQ)
 *
 * Every WhatsApp send is a job here; scheduling is the `delay` option rather
 * than a polling loop.
 */

import { Queue } from "bullmq";
import { bullMqConnectionOptions } from "../config/redis.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { getCorrelationId } from "../lib/requestContext.js";

const logger = createLogger("message-queue");

export const messageQueue = new Queue("messages", {
  ...bullMqConnectionOptions(),
  defaultJobOptions: {
    attempts: config.queue.maxRetries,
    backoff: {
      type: "exponential",
      delay: config.queue.retryDelayMs,
    },
    removeOnComplete: { count: 500, age: 60 * 60 * 24 * 7 }, // keep 7 days
    removeOnFail: { count: 200, age: 60 * 60 * 24 * 30 }, // keep 30 days
  },
});

messageQueue.on("error", (err) => logger.error({ err }, "BullMQ queue error"));

/**
 * Job name constants
 */
export const JobNames = {
  SEND_TEXT: "send-text",
  SEND_MEDIA: "send-media",
  SEND_ALBUM: "send-album",
  SEND_POLL: "send-poll",
  SEND_INTERACTIVE: "send-interactive",
  CAMPAIGN_BATCH: "campaign-batch",
  EDIT_MESSAGE: "edit-message",
  REVOKE_MESSAGE: "revoke-message",
};

/** Types whose payload lives in `record.interactive` rather than text/media. */
const INTERACTIVE_JOB_NAME = {
  poll: JobNames.SEND_POLL,
  buttons: JobNames.SEND_INTERACTIVE,
  list: JobNames.SEND_INTERACTIVE,
};

function recordValue(record, camelCase, snakeCase) {
  return record[camelCase] ?? record[snakeCase];
}

/**
 * Enqueue a persisted MessageQueue record. The Mongo jobId is also the BullMQ
 * job ID, giving the dashboard, API, worker, and calendar one shared identity.
 */
export async function addStoredMessageJob(record) {
  const jobId = String(recordValue(record, "jobId", "job_id"));
  const type = record.type || "text";
  const scheduleAt = recordValue(record, "scheduleAt", "schedule_at");
  const scheduledTime = scheduleAt
    ? new Date(scheduleAt).getTime()
    : Date.now();
  const delay = Math.max(0, scheduledTime - Date.now());
  const mediaPath = recordValue(record, "mediaPath", "media_path");
  const mediaPaths = recordValue(record, "mediaPaths", "media_paths") || [];
  const mediaUrl = recordValue(record, "mediaUrl", "media_url");
  const maxAttempts =
    recordValue(record, "maxAttempts", "max_attempts") ||
    messageQueue.opts.defaultJobOptions?.attempts ||
    5;

  const name =
    INTERACTIVE_JOB_NAME[type] ??
    (type === "text"
      ? JobNames.SEND_TEXT
      : type === "album"
        ? JobNames.SEND_ALBUM
        : JobNames.SEND_MEDIA);

  const requestId = getCorrelationId();
  return messageQueue.add(
    name,
    {
      mongoJobId: jobId,
      jid: record.jid,
      type,
      text: record.text || null,
      mediaPath: mediaPath || null,
      mediaPaths,
      mediaUrl: mediaUrl || null,
      caption: record.caption || "",
      interactive: record.interactive || null,
      ptt: Boolean(record.ptt),
      recurrence: record.recurrence || null,
      recurrenceAnchor:
        recordValue(record, "recurrenceAnchor", "recurrence_anchor") || null,
      seriesId: record.seriesId || null,
      scheduleAt: scheduleAt ? new Date(scheduleAt).toISOString() : null,
      source: record.source || "dashboard",
      ...(requestId ? { requestId } : {}),
    },
    { delay, jobId, attempts: maxAttempts },
  );
}

export async function removeStoredMessageJob(jobId) {
  const job = await messageQueue.getJob(String(jobId));
  if (!job) return false;
  const state = await job.getState();
  if (state === "active") {
    throw new Error("Cannot modify a message while it is processing");
  }
  await job.remove();
  return true;
}

export async function inspectStoredMessageJob(jobId) {
  const job = await messageQueue.getJob(String(jobId));
  if (!job) return null;
  return {
    state: await job.getState(),
    attemptsMade: job.attemptsMade,
    failedReason: job.failedReason,
    result: job.returnvalue,
  };
}

export async function replaceStoredMessageJob(record) {
  const jobId = String(recordValue(record, "jobId", "job_id"));
  await removeStoredMessageJob(jobId);
  return addStoredMessageJob(record);
}

export async function closeMessageQueue() {
  await messageQueue.close();
}

/**
 * Add a single send-text job
 */
export async function addTextJob({
  jid,
  text,
  source = "dashboard",
  delayMs = 0,
  jobId,
  recurrence = null,
  seriesId = null,
  scheduleAt = null,
}) {
  return messageQueue.add(
    JobNames.SEND_TEXT,
    { jid, text, source, recurrence, seriesId, scheduleAt },
    {
      delay: delayMs,
      jobId,
    },
  );
}

/**
 * Add a single send-media job
 */
export async function addMediaJob({
  jid,
  type,
  mediaPath,
  caption,
  ptt = false,
  source = "dashboard",
  delayMs = 0,
  jobId,
  recurrence = null,
  seriesId = null,
  scheduleAt = null,
}) {
  return messageQueue.add(
    JobNames.SEND_MEDIA,
    {
      jid,
      type,
      mediaPath,
      caption,
      ptt,
      source,
      recurrence,
      seriesId,
      scheduleAt,
    },
    {
      delay: delayMs,
      jobId,
    },
  );
}

/**
 * Add a send-album job (grouped images)
 */
export async function addAlbumJob({
  jid,
  mediaPaths,
  caption,
  source = "dashboard",
  delayMs = 0,
  jobId,
  recurrence = null,
  seriesId = null,
  scheduleAt = null,
}) {
  return messageQueue.add(
    JobNames.SEND_ALBUM,
    {
      jid,
      type: "album",
      mediaPaths,
      caption,
      source,
      recurrence,
      seriesId,
      scheduleAt,
    },
    {
      delay: delayMs,
      jobId,
    },
  );
}

/**
 * Queue a batch of campaign recipient jobs
 * @param {string} campaignId - MongoDB Campaign ID
 * @param {Array}  recipients - Array of { jid, name, index }
 * @param {Object} messageData - { messageType, text, caption, mediaPaths, ptt }
 * @param {Array}  delays - Array of delay ms per recipient (same length as recipients)
 */
export async function addCampaignBatch(
  campaignId,
  recipients,
  messageData,
  delays,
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
      jid: r.jid,
      name: r.name,
      ...messageData,
      ...(r.messageData || {}),
      ...(requestId ? { requestId } : {}),
    },
    opts: {
      delay: Math.max(0, Number(delays[i]) || 0),
      jobId: `campaign-${campaignId}-${r.index}`, // Idempotent — prevents double-queue
      attempts: 3,
      backoff: { type: "fixed", delay: 60_000 },
    },
  }));

  const added = await messageQueue.addBulk(jobs);
  logger.info(
    `Queued ${added.length} campaign jobs for campaign ${campaignId}`,
  );
  return added;
}

/**
 * Rewrite the body of a campaign's not-yet-sent jobs.
 *
 * The recipient never sees an edit marker for these — nothing was delivered, so
 * the new text simply *is* the message. A job already running is left alone and
 * reported back, because its content is on its way to WhatsApp and a caller
 * that assumed otherwise would tell the operator the wrong thing.
 *
 * @param {string} campaignId
 * @param {number[]} indices recipient indices still queued
 * @param {{text?: string, caption?: string}} content
 * @returns {Promise<{rewritten: number, missed: number}>}
 */
export async function rewriteQueuedCampaignJobs(campaignId, indices, content) {
  let rewritten = 0;
  let missed = 0;

  for (const index of indices) {
    const job = await messageQueue.getJob(`campaign-${campaignId}-${index}`);
    if (!job) {
      missed++;
      continue;
    }
    const state = await job.getState();
    if (state !== "waiting" && state !== "delayed") {
      missed++;
      continue;
    }
    await job.updateData({
      ...job.data,
      ...(content.text !== undefined ? { text: content.text } : {}),
      ...(content.caption !== undefined ? { caption: content.caption } : {}),
    });
    rewritten++;
  }

  return { rewritten, missed };
}

/**
 * Queue an edit or revoke across every recipient of a campaign.
 *
 * A single sent message is edited or revoked through a durable worker command,
 * which returns a result the operator sees immediately. A campaign cannot use
 * that path: rewriting five hundred delivered messages is five hundred sends as
 * far as WhatsApp is concerned, and firing them unthrottled is exactly the
 * pattern that gets an account banned. So they go through the `messages` queue
 * instead, inheriting its concurrency of 1 and its per-minute limiter.
 *
 * The job ID embeds the revision counter, not a timestamp: re-issuing the same
 * revision is then idempotent, while a genuinely new edit gets a fresh ID
 * instead of colliding with the previous one and being dropped.
 *
 * @param {string} campaignId
 * @param {"edit-message"|"revoke-message"} action
 * @param {Array<{index: number, jid: string, messageKey: object, text?: string}>} entries
 * @param {number[]} delays per-entry delay in ms, same length as `entries`
 * @param {number} revision monotonic counter stored on the campaign
 */
export async function addCampaignRevisionBatch(
  campaignId,
  action,
  entries,
  delays,
  revision,
) {
  if (action !== JobNames.EDIT_MESSAGE && action !== JobNames.REVOKE_MESSAGE) {
    throw new Error(`Unknown revision action: ${action}`);
  }
  if (!Array.isArray(delays) || delays.length !== entries.length) {
    throw new Error("Campaign revisions and delays must have equal lengths");
  }

  const requestId = getCorrelationId();
  const jobs = entries.map((entry, i) => ({
    name: action,
    data: {
      campaignId,
      recipientIndex: entry.index,
      jid: entry.jid,
      messageKey: entry.messageKey,
      text: entry.text || null,
      ...(requestId ? { requestId } : {}),
    },
    opts: {
      delay: Math.max(0, Number(delays[i]) || 0),
      jobId: `revision-${campaignId}-${revision}-${entry.index}`,
      attempts: 3,
      backoff: { type: "fixed", delay: 60_000 },
    },
  }));

  const added = await messageQueue.addBulk(jobs);
  logger.info(
    `Queued ${added.length} ${action} jobs for campaign ${campaignId} (revision ${revision})`,
  );
  return added;
}

export default messageQueue;
