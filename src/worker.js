/**
 * Background Worker Process
 * Entry point for the separate worker that:
 * 1. Connects to MongoDB
 * 2. Initializes Baileys WhatsApp socket
 * 3. Consumes BullMQ jobs from the 'messages' queue
 * 4. Publishes events to Redis Pub/Sub
 *
 * Start with: node src/worker.js
 */

import "dotenv/config";
import { Worker } from "bullmq";
import { connectMongoDB } from "./config/mongoose.js";
import { redisConnection, createRedisPubSub } from "./config/redis.js";
import { createLogger, logger } from "./lib/logger.js";
import { processMessageJob } from "./workers/messageProcessor.js";
import { CHANNELS } from "./events/channels.js";

const workerLogger = createLogger("worker");

let sock = null;
let publisher = null;

async function startWorker() {
  try {
    workerLogger.info("Starting background worker...");

    // 1. Connect to MongoDB
    await connectMongoDB();
    workerLogger.info("MongoDB connected");

    // 2. Create Redis publisher (separate connection for pub/sub)
    publisher = createRedisPubSub();

    // 3. Initialize Baileys socket
    const { initWhatsApp } = await import("./services/whatsapp.js");
    // Worker uses its own pseudo-wss object that publishes to Redis
    const redisBroadcast = {
      clients: {
        forEach: () => {}, // No-op — worker doesn't have websocket clients
        has: () => false,
      },
    };

    // Create a publisher-backed broadcaster for whatsapp.js
    const redisBroadcaster = {
      publish: (event, data) => {
        if (event === "session") {
          publisher
            .publish(CHANNELS.SESSION_UPDATE, JSON.stringify(data))
            .catch(() => {});
        } else if (event === "sync") {
          publisher
            .publish(CHANNELS.SYNC_PROGRESS, JSON.stringify(data))
            .catch(() => {});
        }
      },
    };

    sock = await initWhatsApp(redisBroadcaster);
    workerLogger.info("Baileys socket initialized");

    // 4. Start BullMQ worker
    const worker = new Worker(
      "messages",
      async (job) => {
        const { getSocket } = await import("./services/whatsapp.js");
        const currentSock = getSocket();
        return processMessageJob(job, currentSock, publisher);
      },
      {
        connection: redisConnection,
        concurrency: 1, // One message at a time (WA rate limit safety)
        limiter: {
          max: 30,
          duration: 60_000, // Max 30 messages per minute
        },
      },
    );

    worker.on("completed", (job) => {
      workerLogger.info({ jobId: job.id, name: job.name }, "Job completed");
    });

    worker.on("failed", (job, err) => {
      workerLogger.error(
        { jobId: job?.id, name: job?.name, err },
        "Job failed",
      );
      publisher
        .publish(
          CHANNELS.JOB_FAILED,
          JSON.stringify({
            bullmqJobId: job?.id,
            jobName: job?.name,
            error: err.message,
            jid: job?.data?.jid,
            campaignId: job?.data?.campaignId,
          }),
        )
        .catch(() => {});
    });

    workerLogger.info("BullMQ worker started — waiting for jobs...");
  } catch (error) {
    workerLogger.error({ err: error }, "Worker failed to start");
    process.exit(1);
  }
}

// Graceful shutdown
process.on("SIGINT", async () => {
  workerLogger.info("Worker shutting down...");
  process.exit(0);
});

process.on("SIGTERM", async () => {
  workerLogger.info("Worker shutting down...");
  process.exit(0);
});

process.on("uncaughtException", (error) => {
  workerLogger.error({ err: error }, "Uncaught exception in worker");
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  workerLogger.error({ err: reason }, "Unhandled rejection in worker");
});

startWorker();
