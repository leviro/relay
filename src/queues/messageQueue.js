/**
 * Message Queue (BullMQ)
 * Replaces the SQLite setInterval polling model
 */

import { Queue } from "bullmq";
import { redisConnection } from "../config/redis.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("message-queue");

export const messageQueue = new Queue("messages", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 5,
    backoff: {
      type: "exponential",
      delay: 30_000, // 30s initial backoff, doubles on each retry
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
  CAMPAIGN_BATCH: "campaign-batch",
};

/**
 * Add a single send-text job
 */
export async function addTextJob({
  jid,
  text,
  source = "dashboard",
  delayMs = 0,
  jobId,
}) {
  return messageQueue.add(
    JobNames.SEND_TEXT,
    { jid, text, source },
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
}) {
  return messageQueue.add(
    JobNames.SEND_MEDIA,
    { jid, type, mediaPath, caption, ptt, source },
    {
      delay: delayMs,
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
}) {
  return messageQueue.add(
    JobNames.SEND_ALBUM,
    { jid, mediaPaths, caption, source },
    {
      delay: delayMs,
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
  const jobs = recipients.map((r, i) => ({
    name: JobNames.CAMPAIGN_BATCH,
    data: {
      campaignId,
      recipientIndex: r.index,
      jid: r.jid,
      name: r.name,
      ...messageData,
    },
    opts: {
      delay: delays[i],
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

export default messageQueue;
