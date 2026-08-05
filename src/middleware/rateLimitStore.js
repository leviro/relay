/**
 * Shared, Redis-backed counter for every rate limit in the app.
 *
 * An in-process counter is wrong here for two reasons that both bite in
 * production: it **resets on every deploy** — so an attacker mid-way through a
 * brute-force run gets a fresh budget each time the app restarts — and it is
 * **per process**, so the moment the API runs more than one instance the
 * effective limit is the configured limit times the instance count.
 *
 * Redis is already a hard dependency (BullMQ will not run without it), so
 * there is no new infrastructure here — only the counters moving to where all
 * the other cross-process state already lives.
 *
 * **Failure policy: degrade, don't fail closed and don't fail open.** If Redis
 * is unreachable, a limiter that throws takes the whole API down, and one that
 * waves everything through removes brute-force protection at exactly the
 * moment the system is already unhealthy. Instead each store falls back to an
 * in-memory counter for the duration of the outage: weaker than Redis (the
 * per-process caveat returns) but far better than none, and it heals by itself
 * when Redis comes back.
 */

import { MemoryStore } from "express-rate-limit";
import { redisConnection } from "../config/redis.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("rate-limit-store");

/** Redis keys all live under one namespace so they are easy to inspect. */
const KEY_NAMESPACE = "ratelimit";

/**
 * INCR the counter and, only on the first hit of a window, attach the TTL.
 * Doing both in one script keeps it atomic: a crash between a bare INCR and a
 * separate EXPIRE would leave a key with no TTL, which never resets and locks
 * the client out permanently.
 *
 * Returns the new count and the remaining TTL in milliseconds.
 */
const INCREMENT_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return { current, redis.call('PTTL', KEYS[1]) }
`;

/** Don't log every failed command during an outage — once a minute is plenty. */
const OUTAGE_LOG_INTERVAL_MS = 60_000;

/**
 * A hit counter backed by Redis, implementing express-rate-limit's `Store`.
 *
 * @param {string} name distinguishes one limiter's keys from another's
 * @returns {import("express-rate-limit").Store}
 */
export function createRateLimitStore(name) {
  let windowMs = 60_000;
  const fallback = new MemoryStore();
  let lastOutageLogAt = 0;
  let degraded = false;

  const keyOf = (key) => `${KEY_NAMESPACE}:${name}:${key}`;

  /**
   * @param {unknown} error
   */
  const noteOutage = (error) => {
    const now = Date.now();
    if (!degraded || now - lastOutageLogAt > OUTAGE_LOG_INTERVAL_MS) {
      lastOutageLogAt = now;
      logger.error(
        { err: error, limiter: name },
        "Rate limit counter unavailable in Redis — falling back to an in-process counter",
      );
    }
    degraded = true;
  };

  const noteRecovery = () => {
    if (!degraded) return;
    degraded = false;
    logger.info({ limiter: name }, "Rate limit counter restored in Redis");
  };

  return {
    // Keys are shared across instances, so express-rate-limit's
    // double-counting heuristic must not treat them as process-local.
    localKeys: false,
    prefix: `${KEY_NAMESPACE}:${name}:`,

    init(options) {
      windowMs = options.windowMs;
      fallback.init(options);
    },

    async increment(key) {
      try {
        const [totalHits, ttlMs] = await redisConnection.eval(
          INCREMENT_SCRIPT,
          1,
          keyOf(key),
          String(windowMs),
        );
        noteRecovery();
        return {
          totalHits: Number(totalHits),
          resetTime: new Date(Date.now() + Math.max(Number(ttlMs), 0)),
        };
      } catch (error) {
        noteOutage(error);
        return fallback.increment(key);
      }
    },

    async decrement(key) {
      try {
        // Floor at zero: a decrement for a key whose window already expired
        // would otherwise create a fresh key holding -1, which then needs a
        // full window of hits before the limiter counts anything.
        const remaining = await redisConnection.decr(keyOf(key));
        if (remaining <= 0) await redisConnection.del(keyOf(key));
      } catch (error) {
        noteOutage(error);
        await fallback.decrement(key);
      }
    },

    async get(key) {
      try {
        const [hits, ttlMs] = await redisConnection
          .multi()
          .get(keyOf(key))
          .pttl(keyOf(key))
          .exec()
          .then((replies) => replies.map(([, value]) => value));
        if (hits === null) return undefined;
        return {
          totalHits: Number(hits),
          resetTime: new Date(Date.now() + Math.max(Number(ttlMs), 0)),
        };
      } catch (error) {
        noteOutage(error);
        return fallback.get?.(key);
      }
    },

    async resetKey(key) {
      try {
        await redisConnection.del(keyOf(key));
      } catch (error) {
        noteOutage(error);
      }
      await fallback.resetKey(key);
    },

    shutdown() {
      fallback.shutdown?.();
    },
  };
}

/**
 * A plain fixed-window counter for callers that are not express-rate-limit
 * middleware — the `/api/v1` key limiter, which counts per API key rather than
 * per request identity and answers in the external API's own error envelope.
 *
 * @param {string} name
 * @param {string} key
 * @param {number} windowMs
 * @returns {Promise<number>} hits so far in the current window
 */
export async function countHit(name, key, windowMs) {
  const [totalHits] = await redisConnection.eval(
    INCREMENT_SCRIPT,
    1,
    `${KEY_NAMESPACE}:${name}:${key}`,
    String(windowMs),
  );
  return Number(totalHits);
}

export default { createRateLimitStore, countHit };
