/**
 * Whether this installation can actually do its job.
 *
 * The Docker health check used to request `/`, which is the SPA's static HTML
 * shell — Express serves that from disk with no database, no Redis and no
 * worker, so a container whose MongoDB had gone away reported healthy while
 * every request 500'd, and the worker container's check was disabled outright.
 * A green tick that cannot go red is worse than none: it is the thing people
 * look at first during an incident.
 *
 * Three separate questions, because the answers have different consequences:
 *
 *  - **live** — is this process running? A failed liveness check means restart
 *    me, so it must not depend on anything external; a Mongo outage restarting
 *    every replica in a loop turns one incident into two.
 *  - **ready** — can this process serve a request? MongoDB and Redis, the two
 *    things every route touches. A failed readiness check means take me out of
 *    the load balancer, which is exactly right during a database outage.
 *  - **worker** — is anything consuming the queues? The API is perfectly
 *    healthy with a dead worker; nothing gets sent. That is an alert, not a
 *    reason to stop serving the dashboard, so it is a third answer rather than
 *    a term in the second.
 *
 * WhatsApp's own connection is deliberately **not** part of any of these. It
 * drops for reasons outside the operator's control (a phone off the network,
 * WhatsApp rate-limiting) and reconnects by itself; wiring it into liveness
 * would restart a healthy process for a condition restarting cannot fix.
 */

import mongoose from "mongoose";
import { redisConnection } from "../config/redis.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("health");

/** Where the worker announces it is alive. */
export const WORKER_HEARTBEAT_KEY = "wa:worker:heartbeat";

/** How often the worker writes it. */
export const HEARTBEAT_INTERVAL_MS = 15_000;

/**
 * Older than this and the worker counts as gone. Four intervals: long enough
 * that one slow tick during a long job is not an outage, short enough that a
 * crashed worker is noticed within a minute.
 */
export const HEARTBEAT_STALE_MS = 4 * HEARTBEAT_INTERVAL_MS;

/** A dependency check must never be the thing that hangs the health check. */
const PROBE_TIMEOUT_MS = 2000;

/**
 * @template T
 * @param {Promise<T>} promise
 * @param {string} label
 * @returns {Promise<T>}
 */
function withTimeout(promise, label) {
  return Promise.race([
    promise,
    new Promise((_resolve, reject) =>
      setTimeout(
        () => reject(new Error(`${label} did not answer in time`)),
        PROBE_TIMEOUT_MS,
      ).unref(),
    ),
  ]);
}

/**
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
async function checkMongo() {
  try {
    // `readyState` alone lies after a network partition — the driver reports
    // connected until it next tries to use the socket. A ping is the question.
    await withTimeout(
      mongoose.connection.db.admin().command({ ping: 1 }),
      "MongoDB",
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

/**
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
async function checkRedis() {
  try {
    await withTimeout(redisConnection.ping(), "Redis");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

/**
 * The worker's last announcement.
 *
 * @returns {Promise<{alive: boolean, lastSeenAt: string|null, ageMs: number|null}>}
 */
export async function readWorkerHeartbeat() {
  try {
    const raw = await withTimeout(
      redisConnection.get(WORKER_HEARTBEAT_KEY),
      "Redis",
    );
    if (!raw) return { alive: false, lastSeenAt: null, ageMs: null };
    const at = new Date(JSON.parse(raw)?.at);
    if (Number.isNaN(at.getTime())) {
      return { alive: false, lastSeenAt: null, ageMs: null };
    }
    const ageMs = Date.now() - at.getTime();
    return {
      alive: ageMs <= HEARTBEAT_STALE_MS,
      lastSeenAt: at.toISOString(),
      ageMs,
    };
  } catch {
    // Redis being unreachable is reported by the readiness check; from here
    // it only means the worker's state is unknown.
    return { alive: false, lastSeenAt: null, ageMs: null };
  }
}

/**
 * Ping every dependency this process needs to answer a request.
 *
 * @returns {Promise<{ready: boolean, checks: Record<string, {ok: boolean, error?: string}>}>}
 */
export async function checkReadiness() {
  const [mongo, redis] = await Promise.all([checkMongo(), checkRedis()]);
  return { ready: mongo.ok && redis.ok, checks: { mongo, redis } };
}

/**
 * Start announcing that this worker is alive.
 *
 * The key carries a TTL as well as a timestamp, so a worker that dies leaves
 * nothing behind rather than a stale record that has to be aged out by a
 * reader that might not run.
 *
 * @returns {{stop: () => void}}
 */
export function startWorkerHeartbeat() {
  const write = async () => {
    try {
      await redisConnection.set(
        WORKER_HEARTBEAT_KEY,
        JSON.stringify({ at: new Date().toISOString(), pid: process.pid }),
        "PX",
        HEARTBEAT_STALE_MS,
      );
    } catch (error) {
      logger.warn({ err: error }, "Could not write the worker heartbeat");
    }
  };

  void write();
  // `unref` so a heartbeat never keeps the process alive through a shutdown.
  const timer = setInterval(write, HEARTBEAT_INTERVAL_MS);
  timer.unref?.();

  return {
    stop() {
      clearInterval(timer);
    },
  };
}

export default {
  checkReadiness,
  readWorkerHeartbeat,
  startWorkerHeartbeat,
  WORKER_HEARTBEAT_KEY,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_STALE_MS,
};
