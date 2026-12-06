import "dotenv/config";
import "./lib/signalLogGuard.js";

import { Server as SocketIO } from "socket.io";
import { createApp, socketOrigins } from "./app.js";
import { connectMongoDB, getMongooseConnection } from "./config/mongoose.js";
import {
  createRedisPubSub,
  ensureRedisCompatibility,
  redisConnection,
} from "./config/redis.js";
import { CHANNELS } from "./events/channels.js";
import { config } from "./lib/config.js";
import { logger } from "./lib/logger.js";
import { ensureStateDirectories } from "./lib/stateDirs.js";
import {
  isPermittedOrigin,
  originGuard,
  requireSocketAuth,
} from "./middleware/socketAuth.js";
import { WaSession } from "./models/WaSession.js";
import { closeBackupQueue } from "./queues/backupQueue.js";
import { closeCommandQueue } from "./queues/commandQueue.js";
import { closeMessageQueue } from "./queues/messageQueue.js";
import { closeTelegramQueue } from "./queues/telegramQueue.js";
import { closeWebhookQueue } from "./queues/webhookQueue.js";
import { markShuttingDown } from "./routes/health.js";
import { ensureAdminExists } from "./services/auth.js";
import { migrateEmbeddedRecipients } from "./services/campaignRecipients.js";
import { setNotificationPublisher } from "./services/notifications.js";
import { setConnectionState, setSyncState } from "./services/sessionState.js";

// Exported for use in controllers
export let io = null;
let eventSubscriber = null;
// A second client, because a subscribed ioredis connection cannot publish —
// and the API raises its own notifications (an API-key error, a 500).
let notificationPublisher = null;
let embeddedWorkerRuntime = null;
let shuttingDown = false;

// The HTTP surface itself lives in `app.js`, which builds it without touching
// the network. Everything below is about the *process*: bringing up MongoDB
// and Redis, bridging worker events to Socket.IO, and shutting down cleanly.
const { server } = createApp();

/**
 * Initialize and start the application
 */
async function start() {
  try {
    logger.info("Starting Leviro Relay (API Server)...");

    // Before anything writes: the four DATA_ROOT directories, created and
    // proven writable. A state volume that arrived owned by root otherwise
    // starts cleanly, reports ready, and fails on the first upload hours later.
    for (const { dir, path: at } of ensureStateDirectories()) {
      logger.debug({ dir, at }, "State directory ready");
    }

    // Clean old log files
    const { cleanOldLogs } = await import("./lib/logger.js");
    cleanOldLogs(30);

    await ensureRedisCompatibility();

    // Connect to MongoDB (all data is now in MongoDB)
    await connectMongoDB();

    // Ensure admin user exists
    await ensureAdminExists();

    // Campaign recipients moved out of the campaign document. Run from here as
    // well as from the worker, and idempotent, so a campaign opened before the
    // worker is up does not render an empty recipient list.
    await migrateEmbeddedRecipients().catch((error) => {
      logger.error(
        { err: error },
        "Could not migrate embedded campaign recipients",
      );
    });

    // Set up Socket.io on the HTTP server.
    //
    // Every Redis event is re-broadcast to connected sockets below, and that
    // includes `wa:qr` — the WhatsApp pairing code. An unauthenticated socket
    // receiving it can pair its own device to the operator's account, so the
    // handshake is gated the same way the REST surface is.
    //
    // `cors` here only governs the HTTP long-polling transport; browsers do
    // not apply CORS to WebSocket connections at all. `allowRequest` is where
    // the origin is actually enforced.
    io = new SocketIO(server, {
      cors: {
        origin(origin, callback) {
          callback(null, isPermittedOrigin(origin, socketOrigins));
        },
        credentials: true,
      },
      allowRequest: originGuard(socketOrigins),
      // The client only ever receives; nothing it sends is acted on. Cap the
      // inbound frame so a connected client can't push large payloads.
      maxHttpBufferSize: 64 * 1024,
    });
    io.use(requireSocketAuth);
    io.on("connection", (socket) => {
      socket.on("error", (err) =>
        logger.warn({ err, socketId: socket.id }, "Socket error"),
      );
    });
    logger.info(
      {
        origins: socketOrigins.length ? socketOrigins : "loopback-and-private",
      },
      "Socket.io initialized with handshake authentication",
    );

    // Seed the API's in-memory status from the state owned by the worker.
    try {
      const session = await WaSession.findOne({
        sessionId: "default",
      }).lean();
      if (session) {
        setConnectionState({
          status: session.status || "disconnected",
          phoneNumber: session.phoneNumber || null,
          name: session.name || null,
          profileImage: session.profileImage || null,
          lastConnected: session.updatedAt
            ? new Date(session.updatedAt).toISOString()
            : null,
          // A session the worker could not decrypt. Seeded here because the
          // worker announces it once, over fire-and-forget pub/sub, and this
          // process may not have been subscribed yet.
          authError: session.data?.authError || null,
        });
      }
    } catch (seedErr) {
      logger.warn(
        { err: seedErr },
        "Failed to seed session state from MongoDB",
      );
    }

    // Bridge Redis Pub/Sub events to Socket.io and mirror state locally
    try {
      eventSubscriber = createRedisPubSub();
      await eventSubscriber.subscribe(...Object.values(CHANNELS));
      eventSubscriber.on("message", (channel, message) => {
        try {
          const data = JSON.parse(message);
          io.emit(channel, data); // Broadcast to all connected browsers

          // Mirror session/sync updates into the API's in-memory state so
          // server-side renders (e.g. /session, /compose) see fresh data.
          if (channel === CHANNELS.SESSION_UPDATE) {
            setConnectionState(data);
            if (data?.sync) setSyncState(data.sync);
          } else if (channel === CHANNELS.SYNC_PROGRESS) {
            setSyncState(data);
          } else if (channel === CHANNELS.QR_UPDATE) {
            setConnectionState({ status: "qr", qr: data?.qr || null });
          }
        } catch {
          /* ignore parse errors */
        }
      });
      notificationPublisher = createRedisPubSub();
      setNotificationPublisher(notificationPublisher);
      logger.info("Redis Pub/Sub bridge to Socket.io started");
    } catch (redisErr) {
      logger.warn(
        { err: redisErr },
        "Redis not available — real-time updates disabled",
      );
    }

    if (config.workerMode === "single") {
      const { startWorkerRuntime } = await import("./workers/runtime.js");
      embeddedWorkerRuntime = await startWorkerRuntime();
      logger.info("Embedded BullMQ/WhatsApp worker runtime started");
    } else {
      logger.info("API ready — WhatsApp and BullMQ execution run in worker.js");
    }

    // Bind to the configured address, not to every interface:
    // APP_BIND_ADDRESS is the bind address when set (loopback by default),
    // otherwise HOST — and ignoring either used to expose the API on
    // 0.0.0.0 despite HOST=localhost. In a container both are 0.0.0.0 (see
    // compose.yaml and the Dockerfile) because Docker's published port can
    // only reach a listener on the container's own interfaces.
    server.listen(config.port, config.bindAddress, () => {
      logger.info(
        `API Server running on http://${config.bindAddress}:${config.port}`,
      );
      logger.info(`Environment: ${config.nodeEnv}`);
      // Under PM2 (`wait_ready: true` in ecosystem.config.cjs) this is what
      // flips the process to "online" — only now, with MongoDB connected and
      // the socket listening, is that true. A no-op under plain `node`.
      process.send?.("ready");
    });
  } catch (error) {
    logger.error({ err: error }, "Failed to start application");
    process.exit(1);
  }
}

function closeHttpServer() {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve) => server.close(() => resolve()));
}

function closeSocketIo() {
  if (!io) return Promise.resolve();
  io.disconnectSockets(true);
  return io.close();
}

const SHUTDOWN_TIMEOUT_MS = 12_000;

async function shutdown(signal) {
  if (shuttingDown) {
    logger.warn({ signal }, "Forced API shutdown requested");
    process.exit(1);
  }
  shuttingDown = true;
  const forceExit = setTimeout(() => {
    logger.fatal(
      { signal, timeoutMs: SHUTDOWN_TIMEOUT_MS },
      "API graceful shutdown timed out — forcing exit",
    );
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref?.();
  // Readiness starts failing before the socket closes, so a load balancer
  // stops sending new requests here while the in-flight ones finish.
  markShuttingDown();
  logger.info({ signal }, "API shutting down gracefully...");

  const results = await Promise.allSettled([
    eventSubscriber?.quit(),
    notificationPublisher?.quit(),
  ]);
  for (const result of results) {
    if (result.status === "rejected") {
      logger.warn({ err: result.reason }, "A network listener failed to close");
    }
  }

  await closeSocketIo().catch((error) => {
    logger.warn({ err: error }, "Socket.io failed to close");
  });
  await closeHttpServer().catch((error) => {
    logger.warn({ err: error }, "HTTP server failed to close");
  });

  await embeddedWorkerRuntime?.close().catch((error) => {
    logger.warn({ err: error }, "Embedded worker runtime failed to close");
  });

  await Promise.allSettled([
    closeCommandQueue(),
    closeMessageQueue(),
    closeTelegramQueue(),
    closeBackupQueue(),
    closeWebhookQueue(),
  ]);
  await Promise.allSettled([
    redisConnection.quit(),
    getMongooseConnection().close(),
  ]);
  logger.info("API shutdown complete");
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

process.on("uncaughtException", (error) => {
  logger.fatal({ err: error }, "Uncaught exception — application crashing");
  // Give logger time to flush before exiting
  setTimeout(() => process.exit(1), 500);
});

process.on("unhandledRejection", (reason, promise) => {
  logger.fatal(
    {
      err: reason,
      promise: typeof promise === "object" ? "Promise" : promise,
    },
    "Unhandled rejection — API process exiting",
  );
  // Give logger time to flush before exiting so the supervisor can restart cleanly
  setTimeout(() => process.exit(1), 500).unref?.();
});

// Start the application
start();
