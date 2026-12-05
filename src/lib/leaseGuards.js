/**
 * Pure delivery-lease errors, heartbeat timer, and ownership query guards.
 *
 * Kept free of Mongoose models so worker helpers, services, and tests can
 * compose lease checks and filters without circular dependencies or DB hooks.
 */

import { UnrecoverableError } from "bullmq";

/** Default claim lease duration — aligned with BullMQ worker lockDuration. */
export const DEFAULT_LEASE_MS = 60_000;

/** `$unset` fragment shared by status transitions to clear lease fields. */
export const CLEAR_LEASE = { claimAttemptId: "", claimLeaseUntil: "" };

/**
 * Thrown when another worker currently holds an unexpired lease on the same
 * delivery record. Handled via BullMQ `DelayedError` (when a worker token is
 * present) so retries are not consumed and the active owner is undisturbed.
 */
export class DeliveryLeaseHeldError extends Error {
  /**
   * @param {string} target
   * @param {Date|string|number|null} [leaseUntil]
   */
  constructor(target, leaseUntil = null) {
    super(`Delivery lease currently held for ${target}`);
    this.name = "DeliveryLeaseHeldError";
    this.code = "delivery_lease_held";
    this.leaseUntil = leaseUntil ? new Date(leaseUntil) : null;
  }
}

/** @param {unknown} error @returns {boolean} */
export function isDeliveryLeaseHeldError(error) {
  return (
    error instanceof DeliveryLeaseHeldError ||
    error?.code === "delivery_lease_held" ||
    error?.name === "DeliveryLeaseHeldError"
  );
}

/** @param {unknown} error @returns {boolean} */
export function isUnrecoverableError(error) {
  return (
    error instanceof UnrecoverableError || error?.name === "UnrecoverableError"
  );
}

function leaseOwnershipOrExpired({
  attemptId = null,
  now = new Date(),
  allowCompleted = false,
} = {}) {
  const clauses = [
    { claimAttemptId: null },
    { claimLeaseUntil: null },
    { claimLeaseUntil: { $lte: now } },
  ];
  if (attemptId) clauses.unshift({ claimAttemptId: attemptId });
  if (allowCompleted) clauses.unshift({ status: "completed" });
  return clauses;
}

/**
 * MongoDB filter for `mark*JobCompleted` so a stale `completed` handler never
 * resurrects a cancelled job or clears another worker's active lease.
 */
export function completedJobFilter(
  jobId,
  { attemptId, now = new Date() } = {},
) {
  return {
    jobId: String(jobId),
    status: { $ne: "cancelled" },
    $or: leaseOwnershipOrExpired({ attemptId, now, allowCompleted: true }),
  };
}

/**
 * MongoDB filter + update for `mark*JobFailed` so a late/stale failure never
 * overwrites a completed/cancelled record or clears another worker's active lease.
 */
export function failedJobTransition(
  jobId,
  update,
  willRetry,
  { attemptId, now = new Date() } = {},
) {
  return {
    filter: {
      jobId: String(jobId),
      status: { $nin: ["completed", "cancelled"] },
      $or: leaseOwnershipOrExpired({ attemptId, now }),
    },
    mutation: willRetry
      ? { $set: update, $unset: { ...CLEAR_LEASE, processedAt: "" } }
      : { $set: { ...update, processedAt: new Date() }, $unset: CLEAR_LEASE },
  };
}

/**
 * Periodically renew an active lease during a long-running send.
 * Automatically stops if `renewFn` returns `false` (ownership lost/committed).
 *
 * @param {() => Promise<boolean>} renewFn
 * @param {{leaseMs?: number, intervalMs?: number}} [options]
 * @returns {{stop: () => void}}
 */
export function startLeaseHeartbeat(
  renewFn,
  { leaseMs = DEFAULT_LEASE_MS, intervalMs } = {},
) {
  const period = Math.max(25, intervalMs ?? Math.floor(leaseMs / 3));
  let stopped = false;
  const timer = setInterval(() => {
    if (stopped) return;
    Promise.resolve()
      .then(() => renewFn())
      .then((stillOwned) => {
        if (stillOwned === false) {
          stopped = true;
          clearInterval(timer);
        }
      })
      .catch(() => {
        /* transient renewal failure; next tick or lease expiry handles it */
      });
  }, period);
  timer.unref?.();

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
    },
  };
}
