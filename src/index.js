import "dotenv/config";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import csrf from "@dr.pogodin/csurf";
import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { Server as SocketIO } from "socket.io";

import { connectMongoDB, getMongooseConnection } from "./config/mongoose.js";
import {
  createRedisPubSub,
  ensureRedisCompatibility,
  redisConnection,
} from "./config/redis.js";
import { CHANNELS } from "./events/channels.js";
import { config } from "./lib/config.js";
import { logger } from "./lib/logger.js";
import { auditMiddleware } from "./middleware/audit.js";
import { requireAuth } from "./middleware/auth.js";
import { internalOnly } from "./middleware/internalOnly.js";
import { responseEnvelope } from "./middleware/responseEnvelope.js";
// Security middleware
import { sanitizeBody } from "./middleware/sanitize.js";
import { originGuard, requireSocketAuth } from "./middleware/socketAuth.js";
import { WaSession } from "./models/WaSession.js";
import { closeBackupQueue } from "./queues/backupQueue.js";
import { closeCommandQueue } from "./queues/commandQueue.js";
import { closeMessageQueue } from "./queues/messageQueue.js";
import { closeTelegramQueue } from "./queues/telegramQueue.js";
import { closeWebhookQueue } from "./queues/webhookQueue.js";
import apiRoutes, { tokenRoutes } from "./routes/api.js";
// Routes
import authRoutes from "./routes/auth.js";
import backupsRoutes, {
  oauthRouter as backupOauthRoutes,
} from "./routes/backups.js";
import calendarRoutes from "./routes/calendar.js";
import campaignRoutes from "./routes/campaign.js";
import contactsRoutes from "./routes/contacts.js";
import dashboardRoutes from "./routes/dashboard.js";
import docsRoutes from "./routes/docs.js";
import galleryRoutes from "./routes/gallery.js";
import healthRoutes, { markShuttingDown } from "./routes/health.js";
import mediaRoutes from "./routes/media.js";
import notificationsRoutes from "./routes/notifications.js";
import sessionRoutes from "./routes/session.js";
import telegramRoutes from "./routes/telegram.js";
import templatesRoutes from "./routes/templates.js";
import templatesMgRoutes from "./routes/templatesMg.js";
import webhooksRoutes from "./routes/webhooks.js";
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = createServer(app);

// Respect the real client IP only from explicitly trusted proxy hops. This is
// required for per-client login throttling when deployed behind nginx/CDNs.
app.set("trust proxy", config.trustProxy);

// Security middleware
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: [
          "'self'",
          "'unsafe-inline'", // DaisyUI/Tailwind inline styles + React style props
        ],
        styleSrcAttr: ["'unsafe-inline'"],
        fontSrc: ["'self'", "data:"],
        imgSrc: ["'self'", "data:", "blob:"],
        mediaSrc: ["'self'", "blob:"],
        connectSrc: [
          "'self'",
          "ws:",
          "wss:",
          "https://api.country.is",
          // Firebase Cloud Messaging, used only when an operator configures
          // push. Listing the endpoints does not load anything — without a
          // Firebase project the SDK is never even imported — but the policy
          // has to permit them or registration fails with an opaque error.
          "https://fcmregistrations.googleapis.com",
          "https://firebaseinstallations.googleapis.com",
          "https://fcm.googleapis.com",
        ],
      },
    },
  }),
);
app.use(compression());

/**
 * Exact origins allowed to make credentialed cross-origin requests, HTTP and
 * WebSocket alike.
 *
 * `config.host` used to be listed here, but it is a hostname ("localhost",
 * "0.0.0.0") — never a full origin — so in production the allowlist could
 * only ever fail closed. `appBaseUrl` is the real externally reachable origin
 * and is already configured for the Google OAuth redirect.
 *
 * In development the list is empty, which both `cors` and the socket origin
 * guard read as "allow any" — a Vite dev server on an arbitrary port has to
 * be able to connect.
 */
const socketOrigins = config.isProd
  ? [config.appBaseUrl, process.env.EXTRA_ALLOWED_ORIGIN].filter(Boolean)
  : [];

app.use(
  cors({
    origin: socketOrigins.length ? socketOrigins : true,
    credentials: true,
  }),
);

/**
 * Body parsing, in two sizes.
 *
 * The global limit used to be 50 MB, applied before authentication, before
 * CSRF and before any route's own rate limiter — so an anonymous client could
 * make this process receive and parse 50 MB of JSON, repeatedly, and only then
 * be told 401. A handful of concurrent requests is enough to matter, and the
 * audit middleware then took a copy of whatever was parsed.
 *
 * Media never travelled this way in the first place: uploads are multipart and
 * are bounded by multer's own `limits`. What is left is ordinary JSON, and the
 * only endpoints where that legitimately gets large are the bulk ones — a
 * campaign carries up to 5,000 recipients (see `MAX_API_RECIPIENTS`), which is
 * a few hundred KB. They are listed here explicitly and everything else lives
 * inside 256 KB.
 *
 * These parsers run first and mark the request as read, so the small global
 * pair below is a no-op for them rather than a second, conflicting limit.
 */
const BULK_JSON_LIMIT = "4mb";
const BULK_JSON_PATHS = [
  "/api/campaign",
  "/api/contacts",
  "/api/telegram",
  "/api/compose",
  "/api/v1",
];
for (const mountPath of BULK_JSON_PATHS) {
  app.use(mountPath, express.json({ limit: BULK_JSON_LIMIT }));
  app.use(
    mountPath,
    express.urlencoded({ extended: true, limit: BULK_JSON_LIMIT }),
  );
}

app.use(express.json({ limit: "256kb" }));
app.use(express.urlencoded({ extended: true, limit: "256kb" }));
app.use(cookieParser(config.sessionSecret));

// Input sanitization (XSS protection)
app.use(sanitizeBody());

/**
 * Web Share Target — the fallback leg.
 *
 * The share arrives as a cross-origin POST from the OS, so it can never carry
 * a CSRF token; it is mounted here, ahead of the CSRF middleware, for the same
 * reason `/api/media` sits ahead of `internalOnly`. Nothing is read from the
 * body and nothing is written, so there is no state to forge.
 *
 * Normally this handler never runs: the service worker answers the POST from
 * inside the app and the request does not reach the network at all. It runs
 * when the worker is not yet controlling the page — the very first launch
 * after install, or a hard reload — and all it can do is say so. Accepting the
 * files here would mean uploading them to the server before the operator has
 * chosen what to do with them, which is exactly what the worker exists to
 * avoid.
 */
app.post("/share-target", (_req, res) => {
  res.redirect(303, "/share?error=unavailable");
});

// CSRF Protection
const csrfProtection = csrf({
  cookie: {
    httpOnly: true,
    secure: config.nodeEnv === "production",
    sameSite: "strict",
  },
});

// API-key routes do not use browser cookies; all cookie-authenticated routes
// remain behind CSRF protection.
app.use((req, res, next) => {
  if (req.path.startsWith("/api/v1/")) {
    return next();
  }
  csrfProtection(req, res, next);
});

// Make CSRF token available to all views
app.use((req, res, next) => {
  res.locals.csrfToken = req.csrfToken ? req.csrfToken() : null;
  if (res.locals.csrfToken) {
    res.cookie("XSRF-TOKEN", res.locals.csrfToken, {
      httpOnly: false,
      secure: config.nodeEnv === "production",
      sameSite: "strict",
      path: "/",
    });
  }
  next();
});

app.use(morgan("dev"));

// Static files
app.use(express.static(path.join(__dirname, "../public")));
app.use(
  "/uploads",
  requireAuth,
  express.static(path.join(__dirname, "../uploads")),
);

// Cached binary media (channel avatars). Mounted ahead of the audit log and
// the `internalOnly` gate because these URLs are loaded by <img> tags, which
// cannot send custom headers and would otherwise flood the audit collection.
app.use("/api/media", mediaRoutes);

// Google's OAuth redirect lands here as a top-level browser navigation, so it
// cannot send `X-Requested-With` either — same reason, same placement. Still
// behind requireAuth (see src/routes/backups.js).
app.use("/api/backups/oauth", backupOauthRoutes);

// The public API reference. Outside /api entirely, so it sits ahead of the
// audit log, the response envelope and the internalOnly gate — it is a page a
// third-party developer opens in a browser, not an app endpoint.
app.use("/docs", docsRoutes);

// Liveness/readiness, for the container runtime. Ahead of the audit log
// because a probe every ten seconds would otherwise be most of what the
// collection holds, and unauthenticated because a probe has no session — see
// src/routes/health.js for what that means for the payload.
app.use("/health", healthRoutes);

// Audit logging — logs every API/mutation request to MongoDB
app.use(auditMiddleware);
app.use("/api", responseEnvelope);
app.use("/api", internalOnly);

// JSON API routes
app.get("/api/auth/csrf", (_req, res) => {
  res.json({
    success: true,
    data: null,
    message: "CSRF token cookie refreshed",
  });
});
app.use("/api/auth", authRoutes);
app.use("/api/auth", tokenRoutes);
app.use("/api/session", sessionRoutes);
app.use("/api/contacts", contactsRoutes);
app.use("/api/gallery", galleryRoutes);
app.use("/api/simple-templates", templatesRoutes);
app.use("/api/calendar", calendarRoutes);
app.use("/api/campaign", campaignRoutes);
app.use("/api/templates", templatesMgRoutes);
app.use("/api/telegram", telegramRoutes);
app.use("/api/backups", backupsRoutes);
app.use("/api/webhooks", webhooksRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/v1", apiRoutes);
app.use("/api", dashboardRoutes);

app.use("/api", (_req, res) => {
  res.status(404).json({ success: false, error: "Endpoint not found" });
});

// Express 5 requires named wildcards. This SPA fallback also matches `/`.
app.get("/{*splat}", (_req, res) => {
  res.sendFile(path.join(__dirname, "../public/app/index.html"));
});

// Error handling middleware
app.use((err, req, res, _next) => {
  // A body over the limit is the client's problem and it has a fix — saying
  // "internal server error" to it sends the operator looking at the wrong
  // half of the system, and the payload never reached a handler so there is
  // nothing to hide.
  if (err?.type === "entity.too.large") {
    logger.warn(
      { url: req.originalUrl, limit: err.limit, length: err.length },
      "Rejected an oversized request body",
    );
    return res.status(413).json({
      success: false,
      error: "Request body is too large",
    });
  }

  // Ensure err is an Error instance for proper serialization
  let error = err;
  if (!(err instanceof Error)) {
    error = new Error(typeof err === "string" ? err : JSON.stringify(err));
    error.originalError = err;
  }

  // Enhanced error logging with request context
  logger.error(
    {
      err: error,
      originalError: err,
      request: {
        method: req.method,
        url: req.originalUrl,
        contentType: req.get("content-type"),
      },
      stack: error.stack,
    },
    `Unhandled error on ${req.method} ${req.originalUrl}`,
  );

  if (req.path.startsWith("/api/")) {
    return res.status(error.status || 500).json({
      success: false,
      error:
        config.nodeEnv === "production"
          ? "Internal server error"
          : error.message,
    });
  }

  res.status(error.status || 500).json({
    success: false,
    error:
      config.nodeEnv === "production" ? "Internal server error" : error.message,
  });
});

/**
 * Initialize and start the application
 */
async function start() {
  try {
    logger.info("Starting WhatsApp Scheduler (API Server)...");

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
        origin: socketOrigins.length ? socketOrigins : true,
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
      { origins: socketOrigins.length ? socketOrigins : "any" },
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

    server.listen(config.port, () => {
      logger.info(`API Server running on http://${config.host}:${config.port}`);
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

async function shutdown(signal) {
  if (shuttingDown) {
    logger.warn({ signal }, "Forced API shutdown requested");
    process.exit(1);
  }
  shuttingDown = true;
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
  logger.error(
    {
      err: reason,
      promise: typeof promise === "object" ? "Promise" : promise,
    },
    "Unhandled rejection detected",
  );
});

// Start the application
start();
