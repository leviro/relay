/**
 * Background Worker Process
 * Entry point for the separate worker that:
 * 1. Connects to MongoDB
 * 2. Initializes Baileys WhatsApp socket
 * 3. Consumes BullMQ jobs from the 'messages' queue
 * 4. Consumes durable API commands and publishes real-time events
 *
 * Start with: node src/worker.js
 */

import "dotenv/config";
import "./lib/signalLogGuard.js";
import { connectMongoDB, getMongooseConnection } from "./config/mongoose.js";
import { ensureRedisCompatibility, redisConnection } from "./config/redis.js";
import { createLogger } from "./lib/logger.js";
import { ensureStateDirectories } from "./lib/stateDirs.js";
import { closeBackupQueue } from "./queues/backupQueue.js";
import { closeMessageQueue } from "./queues/messageQueue.js";
import { closeTelegramQueue } from "./queues/telegramQueue.js";
import { closeWebhookQueue } from "./queues/webhookQueue.js";
import { startWorkerRuntime } from "./workers/runtime.js";

const workerLogger = createLogger("worker");

let runtime = null;
let shuttingDown = false;

async function startWorker() {
  try {
    workerLogger.info("Starting background worker...");

    // The same four directories the API ensures. In Docker these two run as
    // separate containers over one shared `DATA_ROOT` volume, so whichever
    // starts first creates them and the other confirms it can write — which is
    // exactly the property a backup run (worker) reading the gallery (written
    // by the API) depends on.
    ensureStateDirectories();

    await ensureRedisCompatibility();

    // 1. Connect to MongoDB
    await connectMongoDB();

    runtime = await startWorkerRuntime();
    workerLogger.info("Background worker ready — waiting for jobs...");
    // Under PM2 (`wait_ready: true` in ecosystem.config.cjs) this is what
    // flips the process to "online". A no-op under plain `node`.
    process.send?.("ready");
  } catch (error) {
    workerLogger.error({ err: error }, "Worker failed to start");
    process.exit(1);
  }
}

const SHUTDOWN_TIMEOUT_MS = 50_000;

// Graceful shutdown
async function shutdown(signal) {
  if (shuttingDown) {
    workerLogger.warn({ signal }, "Forced worker shutdown requested");
    process.exit(1);
  }
  shuttingDown = true;
  const forceExit = setTimeout(() => {
    workerLogger.fatal(
      { signal, timeoutMs: SHUTDOWN_TIMEOUT_MS },
      "Worker graceful shutdown timed out — forcing exit",
    );
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref?.();
  workerLogger.info(
    { signal },
    "Worker shutting down; waiting for the active job to finish...",
  );

  try {
    await runtime?.close();
    await Promise.allSettled([
      closeMessageQueue(),
      closeTelegramQueue(),
      closeBackupQueue(),
      closeWebhookQueue(),
    ]);
    await Promise.allSettled([
      redisConnection.quit(),
      getMongooseConnection().close(),
    ]);
    workerLogger.info("Worker shutdown complete");
    process.exit(0);
  } catch (error) {
    workerLogger.error({ err: error }, "Worker shutdown failed");
    process.exit(1);
  }
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

process.on("uncaughtException", (error) => {
  workerLogger.error({ err: error }, "Uncaught exception in worker");
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  workerLogger.fatal(
    { err: reason },
    "Unhandled rejection in worker — exiting",
  );
  setTimeout(() => process.exit(1), 500).unref?.();
});

startWorker();
