/**
 * Shared BullMQ Worker Helpers
 *
 * Extracted from `workers/runtime.js` to keep worker wiring modular and within
 * complexity budget:
 * - Uniform `error` + `stalled` listeners on every worker
 * - Custom Telegram backoff strategy honoring `retry_after`
 * - `AsyncLocalStorage` correlation-context wrapper for every worker job
 * - Accurate `willRetry` calculation accounting for `UnrecoverableError`
 */

import { COMMANDS } from "../events/channels.js";
import { verifySignedCommand } from "../lib/commandAuth.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { runWithRequestContext } from "../lib/requestContext.js";
import { isUnrecoverableError } from "../services/deliveryLease.js";
import { commandHandlers } from "./commandHandlers.js";
import { retryDelayFor } from "./telegramHelpers.js";

const logger = createLogger("worker-runtime");

const DURABLE_COMMAND_MAX_AGE_MS = 30 * 60 * 1000;
const VALIDATION_COMMAND_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_BACKOFF_MS = 10 * 60 * 1000;
const MAX_TELEGRAM_RETRY_AFTER_MS = 60 * 60 * 1000;

/**
 * Standard worker lock durations: 60s for fast sends/commands/webhooks, 120s
 * for long-running backup archives and bulk contact validation.
 */
export const WORKER_LOCK_OPTIONS = {
  standard: { lockDuration: 60_000, maxStalledCount: 2 },
  longRunning: { lockDuration: 120_000, maxStalledCount: 2 },
};

/**
 * Attach both connection-level `error` and lock-loss `stalled` listeners to a
 * BullMQ Worker.
 *
 * @param {import("bullmq").Worker} worker
 * @param {string} queue
 */
export function attachWorkerListeners(worker, queue) {
  worker.on("error", (err) => {
    logger.error({ err, queue }, "Worker connection error");
  });
  worker.on("stalled", (jobId) => {
    logger.warn({ queue, jobId }, "Worker job stalled and will be re-queued");
  });
}

/**
 * Whether BullMQ will retry a failed job.
 *
 * `UnrecoverableError` aborts retries immediately regardless of remaining
 * attempts, so status write-backs must treat it as terminal.
 *
 * @param {import("bullmq").Job|undefined} job
 * @param {unknown} error
 * @returns {boolean}
 */
export function willJobRetry(job, error) {
  if (isUnrecoverableError(error)) return false;
  const attempts = job?.attemptsMade || 1;
  const maxAttempts = job?.opts?.attempts || 1;
  return attempts < maxAttempts;
}

/**
 * BullMQ custom backoff strategy for the Telegram worker.
 *
 * Honors Telegram's `parameters.retry_after` (429 FloodWait) with a small
 * safety pad, and falls back to capped exponential backoff with jitter for
 * ordinary transient errors.
 *
 * @param {number} attemptsMade
 * @param {string} _type
 * @param {unknown} err
 * @param {import("bullmq").Job} [job]
 * @returns {number} delay in ms
 */
export function telegramBackoffStrategy(attemptsMade, _type, err, job) {
  const retryAfterMs = retryDelayFor(err);
  if (retryAfterMs !== null) {
    // Pad slightly so we don't hit Telegram on the exact boundary millisecond.
    return Math.min(
      Math.max(1_000, retryAfterMs + 500),
      MAX_TELEGRAM_RETRY_AFTER_MS,
    );
  }

  const baseDelay =
    job?.opts?.backoff?.delay ?? config.queue?.retryDelayMs ?? 5_000;
  const exp = Math.min(
    baseDelay * 2 ** Math.max(0, (Number(attemptsMade) || 1) - 1),
    MAX_BACKOFF_MS,
  );
  const jitter = Math.floor(Math.random() * Math.min(exp * 0.2, 5_000));
  return Math.round(exp + jitter);
}

/**
 * Wrap a BullMQ job processor so every log line and outbound HTTP call inside
 * it carries the originating `requestId` and `jobId`.
 *
 * @template T
 * @param {(job: import("bullmq").Job) => Promise<T>} processor
 * @returns {(job: import("bullmq").Job) => Promise<T>}
 */
export function withJobContext(processor) {
  return (job) =>
    runWithRequestContext(
      {
        requestId: job?.data?.requestId ?? null,
        jobId: job?.id ? String(job.id) : null,
      },
      () => processor(job),
    );
}

/**
 * Build the durable-command processor (verifies signature, staleness window,
 * and nonce replay before dispatching to `commandHandlers`).
 *
 * @param {import("ioredis").Redis} publisher
 */
export function createCommandProcessor(publisher) {
  const acceptedCommandNonces = new Map();

  return async function processCommand(job) {
    const { command, payload } = job.data || {};
    const commandMaxAge =
      command === COMMANDS.VALIDATE_CONTACTS
        ? VALIDATION_COMMAND_MAX_AGE_MS
        : DURABLE_COMMAND_MAX_AGE_MS;
    const verified = verifySignedCommand(
      payload,
      command,
      Date.now(),
      commandMaxAge,
    );
    if (!verified || !commandHandlers[command]) {
      logger.warn(
        { command, jobId: job.id },
        "Rejected invalid or stale worker command",
      );
      return { rejected: true };
    }

    const now = Date.now();
    for (const [nonce, entry] of acceptedCommandNonces) {
      if (entry.expiresAt <= now) acceptedCommandNonces.delete(nonce);
    }
    const accepted = acceptedCommandNonces.get(verified.nonce);
    if (accepted && accepted.jobId !== job.id) {
      logger.warn(
        { command, jobId: job.id },
        "Rejected replayed worker command",
      );
      return { rejected: true };
    }
    acceptedCommandNonces.set(verified.nonce, {
      jobId: job.id,
      expiresAt: verified.timestamp + commandMaxAge,
    });

    logger.info({ command, jobId: job.id }, "Processing durable command");
    const result = await commandHandlers[command]({
      data: verified.data,
      job,
      publisher,
      log: (message) => logger.info({ command }, message),
    });
    return result ?? { command, completedAt: new Date().toISOString() };
  };
}

export default {
  WORKER_LOCK_OPTIONS,
  attachWorkerListeners,
  willJobRetry,
  telegramBackoffStrategy,
  withJobContext,
  createCommandProcessor,
};
