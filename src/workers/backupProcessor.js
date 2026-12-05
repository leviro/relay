/**
 * BullMQ processor for backups.
 *
 * Thin on purpose: everything a backup does — archive, upload, prune, record —
 * lives in services/backups.js so that "run a backup now" from the API and the
 * nightly scheduled run are literally the same code path, and neither can
 * quietly diverge from the other.
 */

import { UnrecoverableError } from "bullmq";
import { CHANNELS } from "../events/channels.js";
import { createLogger } from "../lib/logger.js";
import { runBackup } from "../services/backups.js";

const logger = createLogger("backup-processor");
const HEARTBEAT_INTERVAL_MS = 30_000;

/**
 * @param {import('bullmq').Job} job
 * @param {import('ioredis').Redis} [publisher]
 * @returns {Promise<object>} the run DTO
 */
export async function processBackupJob(job, publisher) {
  const { destinationId, trigger = "schedule" } = job.data || {};
  if (!destinationId) {
    throw new UnrecoverableError("A backup destination is required");
  }

  const announce = (payload) =>
    publisher
      ?.publish(CHANNELS.BACKUP_PROGRESS, JSON.stringify(payload))
      .catch(() => {
        /* a missed realtime nudge must not fail a completed backup */
      });

  await announce({ destinationId, status: "running", trigger });

  const heartbeat = setInterval(() => {
    job
      .updateProgress?.({ status: "running", at: Date.now() })
      ?.catch?.(() => {});
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();

  try {
    const run = await runBackup(destinationId, { trigger });
    await announce({ destinationId, status: "success", trigger, run });
    return run;
  } catch (error) {
    // The failure is already recorded on the BackupRun row by runBackup; this
    // re-throw is what lets BullMQ retry and what surfaces it in the UI.
    await announce({
      destinationId,
      status: "failed",
      trigger,
      error: error.message,
    });
    logger.error({ err: error, destinationId }, "Backup job failed");
    throw error;
  } finally {
    clearInterval(heartbeat);
  }
}

export default { processBackupJob };
