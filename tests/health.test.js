import { jest } from "@jest/globals";

/**
 * The Docker health check used to request `/` — the SPA's static HTML shell,
 * which Express serves off disk with no MongoDB, no Redis and no worker. A
 * container whose database had gone away therefore reported healthy while
 * every request 500'd, and the worker's check was disabled outright.
 *
 * So the assertions that matter are the negative ones: that a broken
 * dependency actually turns readiness red, and that it does *not* turn
 * liveness red, because a liveness failure means "restart me" and restarting
 * cannot fix somebody else's database.
 */

const ping = jest.fn();
const redisPing = jest.fn();
const redisGet = jest.fn();
const redisSet = jest.fn();

jest.unstable_mockModule("mongoose", () => ({
  default: {
    connection: { db: { admin: () => ({ command: ping }) } },
  },
}));

jest.unstable_mockModule("../src/config/redis.js", () => ({
  redisConnection: { ping: redisPing, get: redisGet, set: redisSet },
}));

const {
  checkReadiness,
  readWorkerHeartbeat,
  startWorkerHeartbeat,
  HEARTBEAT_STALE_MS,
} = await import("../src/services/health.js");

beforeEach(() => {
  jest.clearAllMocks();
  ping.mockResolvedValue({ ok: 1 });
  redisPing.mockResolvedValue("PONG");
  redisGet.mockResolvedValue(null);
  redisSet.mockResolvedValue("OK");
});

describe("readiness", () => {
  test("is ready when both dependencies answer", async () => {
    await expect(checkReadiness()).resolves.toMatchObject({ ready: true });
  });

  test("is not ready when MongoDB does not answer", async () => {
    ping.mockRejectedValue(new Error("no primary available"));
    const result = await checkReadiness();
    expect(result.ready).toBe(false);
    expect(result.checks.mongo.ok).toBe(false);
  });

  test("is not ready when Redis does not answer", async () => {
    redisPing.mockRejectedValue(new Error("ECONNREFUSED"));
    await expect(checkReadiness()).resolves.toMatchObject({ ready: false });
  });

  test("a dependency that hangs is a failure, not a hung probe", async () => {
    // A health check that never answers is read as a timeout by every
    // orchestrator, but it also holds a socket open for as long as the
    // outage lasts.
    ping.mockReturnValue(new Promise(() => {}));
    await expect(checkReadiness()).resolves.toMatchObject({ ready: false });
  }, 10_000);
});

describe("the worker heartbeat", () => {
  test("a fresh beat means alive", async () => {
    redisGet.mockResolvedValue(
      JSON.stringify({ at: new Date().toISOString() }),
    );
    await expect(readWorkerHeartbeat()).resolves.toMatchObject({ alive: true });
  });

  test("an old beat means gone", async () => {
    redisGet.mockResolvedValue(
      JSON.stringify({
        at: new Date(Date.now() - HEARTBEAT_STALE_MS - 1000).toISOString(),
      }),
    );
    await expect(readWorkerHeartbeat()).resolves.toMatchObject({
      alive: false,
    });
  });

  test("no beat at all means gone, not unknown-so-fine", async () => {
    redisGet.mockResolvedValue(null);
    await expect(readWorkerHeartbeat()).resolves.toMatchObject({
      alive: false,
      lastSeenAt: null,
    });
  });

  test("a corrupt beat is not trusted", async () => {
    redisGet.mockResolvedValue("{not json");
    await expect(readWorkerHeartbeat()).resolves.toMatchObject({
      alive: false,
    });
  });

  test("the beat carries its own expiry, so a dead worker leaves nothing", () => {
    const beat = startWorkerHeartbeat();
    beat.stop();
    expect(redisSet).toHaveBeenCalledWith(
      "wa:worker:heartbeat",
      expect.any(String),
      "PX",
      HEARTBEAT_STALE_MS,
    );
  });

  test("a Redis failure never throws out of the heartbeat writer", () => {
    redisSet.mockRejectedValue(new Error("ECONNREFUSED"));
    expect(() => startWorkerHeartbeat().stop()).not.toThrow();
  });
});
