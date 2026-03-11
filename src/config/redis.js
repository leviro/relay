/**
 * Redis Connection
 * Shared ioredis connection factory for BullMQ and Pub/Sub
 */

import Redis from "ioredis";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("redis");

const redisOptions = {
  host: process.env.REDIS_HOST || "localhost",
  port: parseInt(process.env.REDIS_PORT || "6379", 10),
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null, // Required by BullMQ
  enableReadyCheck: false,
  lazyConnect: false,
};

// Main connection for BullMQ (queues, workers)
export const redisConnection = new Redis(redisOptions);

redisConnection.on("connect", () => logger.info("Redis connected (main)"));
redisConnection.on("error", (err) =>
  logger.error({ err }, "Redis error (main)"),
);

/**
 * Create a new Redis connection for Pub/Sub
 * (Pub/Sub connections cannot be reused for commands)
 */
export function createRedisPubSub() {
  const conn = new Redis(redisOptions);
  conn.on("connect", () => logger.info("Redis connected (pubsub)"));
  conn.on("error", (err) => logger.error({ err }, "Redis error (pubsub)"));
  return conn;
}
