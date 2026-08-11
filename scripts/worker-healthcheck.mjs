/**
 * Docker health check for the worker container.
 *
 * The worker serves no HTTP, so it cannot answer `/health/ready` — which is
 * why its health check was simply `disable: true`, and why a worker that had
 * died stayed "up" in `docker ps` while the queue quietly stopped draining.
 *
 * It does write a heartbeat to Redis, so that is what this reads. Its own
 * client, opened and closed per check: this runs every thirty seconds in a
 * separate process, and reusing the application's connection module would drag
 * in the config, the logger and a BullMQ-shaped connection that never
 * disconnects.
 *
 * Exit 0 = healthy, 1 = not.
 */

import Redis from "ioredis";

const KEY = "wa:worker:heartbeat";
const STALE_MS = 60_000;
const TIMEOUT_MS = 4000;

const redis = new Redis({
  host: process.env.REDIS_HOST || "localhost",
  port: Number.parseInt(process.env.REDIS_PORT || "6379", 10),
  password: process.env.REDIS_PASSWORD || undefined,
  lazyConnect: true,
  maxRetriesPerRequest: 1,
  // One attempt, then fail: a health check that retries for a minute reports
  // nothing useful, because Docker has already timed it out.
  retryStrategy: () => null,
});

const bail = setTimeout(() => process.exit(1), TIMEOUT_MS);
bail.unref();

try {
  await redis.connect();
  const raw = await redis.get(KEY);
  const at = raw ? Date.parse(JSON.parse(raw)?.at) : Number.NaN;
  const healthy = Number.isFinite(at) && Date.now() - at <= STALE_MS;
  await redis.quit();
  process.exit(healthy ? 0 : 1);
} catch {
  process.exit(1);
}
