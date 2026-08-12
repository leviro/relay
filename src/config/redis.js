/**
 * Redis Connection
 * Shared ioredis connection factory for BullMQ and Pub/Sub
 */

import { RedisConnection as BullMQRedisConnection } from "bullmq";
import Redis from "ioredis";
import { createLogger } from "../lib/logger.js";
import {
  redisCompatibility,
  redisVersionFromInfo,
} from "../lib/redisVersion.js";

const logger = createLogger("redis");
let compatibilityCheck = null;

/**
 * Under Jest there is no Redis, and an eagerly-connecting client that retries
 * for ever is an open handle no test can close: the whole suite passed and
 * then Jest sat there, which is what "the default test command times out" was.
 * It also filled the output with ECONNREFUSED, burying real failures.
 *
 * So in tests the client is lazy (a suite that never speaks to Redis opens no
 * socket at all) and gives up immediately when it cannot connect — which is
 * also what the rate-limit store's documented degrade-to-memory path wants.
 * Nothing here changes how the app connects anywhere else.
 */
const isTest = process.env.NODE_ENV === "test";

const redisOptions = {
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379", 10),
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null, // Required by BullMQ
  enableReadyCheck: false,
  lazyConnect: isTest,
  ...(isTest ? { retryStrategy: () => null, enableOfflineQueue: false } : {}),
};

// Main connection for BullMQ (queues, workers)
export const redisConnection = new Redis(redisOptions);

redisConnection.once("ready", () => logger.info("Redis connected (main)"));
redisConnection.on("error", (err) =>
  logger.error({ err }, "Redis error (main)"),
);

export function bullMqConnectionOptions() {
  return { connection: redisConnection, skipVersionCheck: true };
}

export function ensureRedisCompatibility() {
  if (!compatibilityCheck) {
    compatibilityCheck = (async () => {
      const version = redisVersionFromInfo(
        await redisConnection.info("server"),
      );
      if (!version) {
        throw new Error("Unable to determine the Redis server version");
      }

      const minimum = BullMQRedisConnection.minimumVersion;
      const recommended = BullMQRedisConnection.recommendedMinimumVersion;
      const compatibility = redisCompatibility(version, minimum, recommended);
      if (compatibility === "unsupported") {
        throw new Error(
          `Redis ${version} is unsupported by BullMQ; version ${minimum} or newer is required`,
        );
      }
      if (compatibility === "upgrade-recommended") {
        logger.warn(
          { currentVersion: version, recommendedVersion: recommended },
          "Redis is supported but below BullMQ's recommended version",
        );
      }
      return version;
    })();
  }
  return compatibilityCheck;
}

/**
 * Create a new Redis connection for Pub/Sub
 * (Pub/Sub connections cannot be reused for commands)
 */
export function createRedisPubSub() {
  const conn = new Redis(redisOptions);
  conn.once("ready", () => logger.info("Redis connected (pubsub)"));
  conn.on("error", (err) => logger.error({ err }, "Redis error (pubsub)"));
  return conn;
}
