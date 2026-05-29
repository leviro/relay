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
import { CHANNELS, COMMANDS } from "./events/channels.js";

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

    // Worker has no WS clients — broadcasts are forwarded via Redis Pub/Sub
    // and re-emitted on Socket.io by the API server.
    const eventToChannel = {
      session: CHANNELS.SESSION_UPDATE,
      sync: CHANNELS.SYNC_PROGRESS,
      qr: CHANNELS.QR_UPDATE,
    };
    const redisBroadcaster = {
      publish: (event, data) => {
        const channel = eventToChannel[event];
        if (!channel) return;
        publisher.publish(channel, JSON.stringify(data)).catch(() => {});
      },
    };

    sock = await initWhatsApp(redisBroadcaster);
    workerLogger.info("Baileys socket initialized");

    // 3b. Subscribe to API → Worker command channels
    const cmdSub = createRedisPubSub();
    await cmdSub.subscribe(...Object.values(COMMANDS));
    cmdSub.on("message", async (channel) => {
      try {
        const { startConnection, deleteSession, refreshData } = await import(
          "./services/whatsapp.js"
        );

        switch (channel) {
          case COMMANDS.CONNECT:
            workerLogger.info("Received CONNECT command from API");
            await startConnection(true);
            break;
          case COMMANDS.LOGOUT:
            workerLogger.info("Received LOGOUT command from API");
            await deleteSession();
            break;
          case COMMANDS.REFRESH:
            workerLogger.info("Received REFRESH command from API");
            await refreshData();
            break;
        }
      } catch (err) {
        workerLogger.error(
          { err, channel },
          "Failed to handle command from API",
        );
      }
    });
    workerLogger.info("Subscribed to API command channels");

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
