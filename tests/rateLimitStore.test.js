/**
 * The counters moved out of process memory because an in-process one resets
 * on every deploy — handing a brute-force run a fresh budget at exactly the
 * wrong moment — and multiplies the effective limit by the instance count.
 *
 * Redis is stubbed here so the test asserts the store's own behaviour (window
 * semantics, the atomic TTL, the degraded path) without needing a server.
 */

import { jest } from "@jest/globals";

/**
 * Minimal stand-in for the ioredis commands the store uses.
 *
 * @param {{failing?: boolean}} [options]
 */
function fakeRedis({ failing = false } = {}) {
  const values = new Map();
  const expiries = new Map();
  const reject = () => Promise.reject(new Error("Redis is unreachable"));

  return {
    values,
    setFailing(next) {
      failing = next;
    },
    eval(_script, _numKeys, key, windowMs) {
      if (failing) return reject();
      const next = (values.get(key) ?? 0) + 1;
      values.set(key, next);
      if (next === 1) expiries.set(key, Number(windowMs));
      return Promise.resolve([next, expiries.get(key) ?? -1]);
    },
    decr(key) {
      if (failing) return reject();
      const next = (values.get(key) ?? 0) - 1;
      values.set(key, next);
      return Promise.resolve(next);
    },
    del(...keys) {
      if (failing) return reject();
      for (const key of keys) {
        values.delete(key);
        expiries.delete(key);
      }
      return Promise.resolve(keys.length);
    },
    multi() {
      const chain = {
        get(key) {
          chain._key = key;
          return chain;
        },
        pttl() {
          return chain;
        },
        exec() {
          if (failing) return reject();
          const key = chain._key;
          return Promise.resolve([
            [null, values.has(key) ? String(values.get(key)) : null],
            [null, expiries.get(key) ?? -1],
          ]);
        },
      };
      return chain;
    },
  };
}

async function loadStore(redis) {
  jest.resetModules();
  jest.unstable_mockModule("../src/config/redis.js", () => ({
    redisConnection: redis,
  }));
  jest.unstable_mockModule("../src/lib/logger.js", () => ({
    createLogger: () => ({
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    }),
  }));
  return import("../src/middleware/rateLimitStore.js");
}

describe("Redis-backed rate limit store", () => {
  test("counts hits per key within a window", async () => {
    const redis = fakeRedis();
    const { createRateLimitStore } = await loadStore(redis);
    const store = createRateLimitStore("login");
    store.init({ windowMs: 60_000 });

    expect((await store.increment("a")).totalHits).toBe(1);
    expect((await store.increment("a")).totalHits).toBe(2);
    // A different client must not inherit the first one's count.
    expect((await store.increment("b")).totalHits).toBe(1);
  });

  test("namespaces keys per limiter, so login and api don't share a budget", async () => {
    const redis = fakeRedis();
    const { createRateLimitStore } = await loadStore(redis);
    const login = createRateLimitStore("login");
    const api = createRateLimitStore("api");
    login.init({ windowMs: 60_000 });
    api.init({ windowMs: 60_000 });

    await login.increment("same-key");
    expect((await api.increment("same-key")).totalHits).toBe(1);
    expect([...redis.values.keys()].sort()).toEqual([
      "ratelimit:api:same-key",
      "ratelimit:login:same-key",
    ]);
  });

  test("reports when the window resets", async () => {
    const redis = fakeRedis();
    const { createRateLimitStore } = await loadStore(redis);
    const store = createRateLimitStore("login");
    store.init({ windowMs: 60_000 });

    const { resetTime } = await store.increment("a");
    // A key with no expiry never resets and locks the client out forever, so
    // the TTL is set in the same atomic step as the increment.
    expect(resetTime.getTime()).toBeGreaterThan(Date.now());
    expect(resetTime.getTime()).toBeLessThanOrEqual(Date.now() + 60_000);
  });

  test("a decrement never leaves a negative counter behind", async () => {
    const redis = fakeRedis();
    const { createRateLimitStore } = await loadStore(redis);
    const store = createRateLimitStore("login");
    store.init({ windowMs: 60_000 });

    // A decrement for an already-expired window would otherwise create a key
    // at -1, which then absorbs a whole window of hits before counting.
    await store.decrement("gone");
    expect(redis.values.has("ratelimit:login:gone")).toBe(false);
  });

  test("resetKey clears the client", async () => {
    const redis = fakeRedis();
    const { createRateLimitStore } = await loadStore(redis);
    const store = createRateLimitStore("login");
    store.init({ windowMs: 60_000 });

    await store.increment("a");
    await store.resetKey("a");
    expect(await store.get("a")).toBeUndefined();
  });

  test("keeps counting in process when Redis is unreachable", async () => {
    const redis = fakeRedis({ failing: true });
    const { createRateLimitStore } = await loadStore(redis);
    const store = createRateLimitStore("login");
    store.init({ windowMs: 60_000 });

    // Degrade, don't fail open: an outage must not remove brute-force
    // protection, and must not take the API down either.
    expect((await store.increment("a")).totalHits).toBe(1);
    expect((await store.increment("a")).totalHits).toBe(2);
  });

  test("returns to Redis once it recovers", async () => {
    const redis = fakeRedis({ failing: true });
    const { createRateLimitStore } = await loadStore(redis);
    const store = createRateLimitStore("login");
    store.init({ windowMs: 60_000 });

    await store.increment("a");
    redis.setFailing(false);
    expect((await store.increment("a")).totalHits).toBe(1);
    expect(redis.values.get("ratelimit:login:a")).toBe(1);
  });

  test("countHit gives the API-key limiter the same shared window", async () => {
    const redis = fakeRedis();
    const { countHit } = await loadStore(redis);

    expect(await countHit("apikey", "key-1", 60_000)).toBe(1);
    expect(await countHit("apikey", "key-1", 60_000)).toBe(2);
    expect(await countHit("apikey", "key-2", 60_000)).toBe(1);
  });
});
