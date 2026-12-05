/**
 * Backup queue (BullMQ).
 *
 * Backups run on their own queue for the same reason Telegram does: the
 * `messages` queue is throttled to a few sends a minute for WhatsApp
 * ban-safety and stalls whenever the Baileys socket is down. A nightly backup
 * must not wait behind either.
 *
 * Scheduling here is a **job scheduler** (BullMQ's repeatable cron), not the
 * `delay` the send queues use. A send is scheduled once for one moment; a
 * backup repeats forever on a cron the operator set, and the schedule has to
 * survive restarts and redeploys without anything re-arming it. Redis holds
 * it, so the API process can change a schedule and the worker process will
 * honour it without a handoff.
 */

import { Queue } from "bullmq";
import { redisConnection } from "../config/redis.js";
import { createLogger } from "../lib/logger.js";
import { getCorrelationId } from "../lib/requestContext.js";

const logger = createLogger("backup-queue");

export const BACKUP_QUEUE_NAME = "backups";

export const JobNames = {
  RUN_BACKUP: "run-backup",
};

export const backupQueue = new Queue(BACKUP_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    // One retry, well spaced. A backup that fails because the destination is
    // unreachable is unlikely to succeed thirty seconds later, and hammering a
    // storage API with a multi-gigabyte upload is its own problem.
    attempts: 2,
    backoff: { type: "fixed", delay: 5 * 60_000 },
    removeOnComplete: { count: 100, age: 60 * 60 * 24 * 30 },
    removeOnFail: { count: 100, age: 60 * 60 * 24 * 30 },
  },
});

backupQueue.on("error", (err) => logger.error({ err }, "Backup queue error"));

/**
 * The scheduler id for a destination. Deriving it from the destination id
 * makes `upsert` genuinely idempotent — editing a schedule replaces the
 * existing timer instead of adding a second one alongside it.
 *
 * @param {string} destinationId
 * @returns {string}
 */
export function schedulerIdFor(destinationId) {
  return `backup-${destinationId}`;
}

/**
 * Bring Redis's timer in line with a destination's stored schedule.
 *
 * Called after every create, update and delete, so the stored configuration
 * is the single source of truth and the queue is a projection of it.
 *
 * @param {object} destination a BackupDestination document
 * @returns {Promise<void>}
 */
export async function syncBackupSchedule(destination) {
  const id = String(destination._id ?? destination.id);
  const schedulerId = schedulerIdFor(id);
  const active = destination.enabled && destination.schedule?.enabled;

  if (!active) {
    await backupQueue.removeJobScheduler(schedulerId).catch(() => {
      /* nothing scheduled is the state we wanted */
    });
    logger.info({ destinationId: id }, "Backup schedule cleared");
    return;
  }

  await backupQueue.upsertJobScheduler(
    schedulerId,
    {
      pattern: destination.schedule.cron,
      tz: destination.schedule.timezone || "UTC",
    },
    {
      name: JobNames.RUN_BACKUP,
      data: { destinationId: id, trigger: "schedule" },
    },
  );
  logger.info(
    {
      destinationId: id,
      cron: destination.schedule.cron,
      tz: destination.schedule.timezone,
    },
    "Backup schedule updated",
  );
}

/**
 * @param {string} destinationId
 * @returns {Promise<void>}
 */
export async function removeBackupSchedule(destinationId) {
  await backupQueue
    .removeJobScheduler(schedulerIdFor(destinationId))
    .catch(() => {});
}

/**
 * Run a backup right now, outside its schedule.
 *
 * @param {string} destinationId
 * @returns {Promise<import("bullmq").Job>}
 */
export async function enqueueBackupNow(destinationId) {
  const requestId = getCorrelationId();
  return backupQueue.add(
    JobNames.RUN_BACKUP,
    {
      destinationId: String(destinationId),
      trigger: "manual",
      ...(requestId ? { requestId } : {}),
    },
    { jobId: `backup-manual-${destinationId}-${Date.now()}` },
  );
}

/**
 * When each destination's scheduler is next due, keyed by destination id.
 * Read from Redis rather than stored on the document, so the answer cannot
 * disagree with the timer that will actually fire.
 *
 * @returns {Promise<Record<string, string>>} ISO timestamps
 */
export async function nextRunTimes() {
  const schedulers = await backupQueue.getJobSchedulers(0, 200).catch(() => []);
  const result = {};
  for (const scheduler of schedulers) {
    const id = String(scheduler.key || scheduler.id || "").replace(
      /^backup-/,
      "",
    );
    if (id && scheduler.next) {
      result[id] = new Date(Number(scheduler.next)).toISOString();
    }
  }
  return result;
}

export async function closeBackupQueue() {
  await backupQueue.close();
}

export default backupQueue;
