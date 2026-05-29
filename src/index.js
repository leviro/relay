import "dotenv/config";
import express from "express";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import expressLayouts from "express-ejs-layouts";
import csrf from "@dr.pogodin/csurf";
import { Server as SocketIO } from "socket.io";

import { connectMongoDB } from "./config/mongoose.js";
import { createRedisPubSub } from "./config/redis.js";
import { CHANNELS } from "./events/channels.js";
import { ensureAdminExists } from "./services/auth.js";
import { initWebSocket } from "./websocket/index.js";
import {
  initWhatsApp,
  setConnectionState,
  setSyncState,
} from "./services/whatsapp.js";
import { WaSession } from "./models/WaSession.js";
import { startScheduler } from "./services/scheduler.js";
import { startQueueProcessor } from "./services/queue.js";
import { logger } from "./lib/logger.js";
import { config } from "./lib/config.js";

// Security middleware
import { sanitizeBody } from "./middleware/sanitize.js";
import { auditMiddleware } from "./middleware/audit.js";

// Routes
import authRoutes from "./routes/auth.js";
import dashboardRoutes from "./routes/dashboard.js";
import sessionRoutes from "./routes/session.js";
import contactsRoutes from "./routes/contacts.js";
import templatesRoutes from "./routes/templates.js";
import calendarRoutes from "./routes/calendar.js";
import apiRoutes from "./routes/api.js";
import campaignRoutes from "./routes/campaign.js";
import templatesMgRoutes from "./routes/templatesMg.js";

// Exported for use in controllers
export let io = null;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = createServer(app);

// Security middleware
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "'unsafe-eval'", // Required for Alpine.js
          "https://cdn.jsdelivr.net", // Alpine
          "cdn.jsdelivr.net",
          "unpkg.com",
          "cdn.tailwindcss.com",
          "cdnjs.cloudflare.com",
        ],
        scriptSrcAttr: ["'unsafe-inline'"],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          "cdn.jsdelivr.net",
          "fonts.googleapis.com",
          "cdn.tailwindcss.com",
          "cdnjs.cloudflare.com",
        ],
        styleSrcAttr: ["'unsafe-inline'"],
        fontSrc: [
          "'self'",
          "fonts.gstatic.com",
          "cdn.jsdelivr.net",
          "data:",
          "cdnjs.cloudflare.com",
          "ka-f.fontawesome.com",
        ],
        imgSrc: ["'self'", "data:", "blob:", "cdn.jsdelivr.net"],
        mediaSrc: ["'self'", "blob:"],
        connectSrc: ["'self'", "ws:", "wss:", "cdn.jsdelivr.net", "ipapi.co"],
      },
    },
  }),
);

app.use(
  cors({
    origin:
      config.nodeEnv === "production"
        ? [
            config.host,
            "http://localhost:3000",
            "http://localhost:5000",
            "http://localhost:5001",
          ]
        : true,
    credentials: true,
  }),
);

// Body parsing
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use(cookieParser(config.sessionSecret));

// Input sanitization (XSS protection)
app.use(sanitizeBody());

// CSRF Protection
const csrfProtection = csrf({
  cookie: {
    httpOnly: true,
    secure: config.nodeEnv === "production",
    sameSite: "strict",
  },
});

// Apply CSRF to all routes except WebSocket
app.use((req, res, next) => {
  if (req.path === "/ws" || req.path.startsWith("/api/")) {
    return next();
  }
  csrfProtection(req, res, next);
});

// Make CSRF token available to all views
app.use((req, res, next) => {
  res.locals.csrfToken = req.csrfToken ? req.csrfToken() : null;
  next();
});

// View engine setup
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.set("view cache", false);
app.use(expressLayouts);
app.set("layout", "layouts/layout");

app.use(morgan("dev"));

// Static files
app.use(express.static(path.join(__dirname, "../public")));
app.use("/uploads", express.static(path.join(__dirname, "../uploads")));

// Audit logging — logs every API/mutation request to MongoDB
app.use(auditMiddleware);

// Routes
app.use("/auth", authRoutes);
app.use("/session", sessionRoutes);
app.use("/contacts", contactsRoutes);
app.use("/templates", templatesRoutes);
app.use("/calendar", calendarRoutes);
app.use("/campaign", campaignRoutes);
app.use("/api/templates", templatesMgRoutes);
app.use("/api/v1", apiRoutes);
app.use("/", dashboardRoutes);

// Error handling middleware
app.use((err, req, res, next) => {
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
        body: req.body,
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

  res.status(error.status || 500).render("error", {
    title: "Error - WhatsApp Scheduler",
    message:
      config.nodeEnv === "production" ? "Something went wrong" : error.message,
    error: config.nodeEnv === "production" ? {} : error,
  });
});

// 404 handler
app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({
      success: false,
      error: "Endpoint not found",
    });
  }
  res
    .status(404)
    .render("404", { title: "Page Not Found - WhatsApp Scheduler" });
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

    // Connect to MongoDB (all data is now in MongoDB)
    await connectMongoDB();
    logger.info("MongoDB connected");

    // Ensure admin user exists
    await ensureAdminExists();

    // Set up Socket.io on the HTTP server
    io = new SocketIO(server, {
      cors: {
        origin: config.nodeEnv === "production" ? config.host : true,
        credentials: true,
      },
    });
    logger.info("Socket.io initialized");

    // In split mode, seed the API's in-memory state from the WaSession doc
    // (the worker keeps it up to date) so the first page render shows the
    // real status instead of "disconnected".
    if (process.env.WORKER_MODE === "separate") {
      try {
        const session = await WaSession.findOne({ sessionId: "default" }).lean();
        if (session) {
          setConnectionState({
            status: session.status || "disconnected",
            phoneNumber: session.phoneNumber || null,
            name: session.name || null,
            lastConnected: session.updatedAt
              ? new Date(session.updatedAt).toISOString()
              : null,
          });
        }
      } catch (seedErr) {
        logger.warn({ err: seedErr }, "Failed to seed session state from MongoDB");
      }
    }

    // Bridge Redis Pub/Sub events to Socket.io and mirror state locally
    try {
      const sub = createRedisPubSub();
      await sub.subscribe(...Object.values(CHANNELS));
      sub.on("message", (channel, message) => {
        try {
          const data = JSON.parse(message);
          io.emit(channel, data); // Broadcast to all connected browsers

          // Mirror session/sync updates into the API's in-memory state so
          // server-side renders (e.g. /session, /compose) see fresh data.
          if (channel === CHANNELS.SESSION_UPDATE) {
            setConnectionState(data);
            if (data && data.sync) setSyncState(data.sync);
          } else if (channel === CHANNELS.SYNC_PROGRESS) {
            setSyncState(data);
          } else if (channel === CHANNELS.QR_UPDATE) {
            setConnectionState({ status: "qr", qr: data?.qr || null });
          }
        } catch {
          /* ignore parse errors */
        }
      });
      logger.info("Redis Pub/Sub bridge to Socket.io started");
    } catch (redisErr) {
      logger.warn(
        { err: redisErr },
        "Redis not available — real-time updates disabled",
      );
    }

    // Initialize WhatsApp connection (API server mode — no Baileys in API process)
    // Baileys runs in the worker process (src/worker.js)
    // But keep legacy single-process support: if WORKER_MODE !== 'separate', start Baileys here too
    if (process.env.WORKER_MODE !== "separate") {
      const wss = initWebSocket(server);
      await initWhatsApp(wss);
      startScheduler();
      startQueueProcessor();
      logger.info("Baileys + queue started in single-process mode");
    } else {
      logger.info("Running in split-process mode — Baileys runs in worker.js");
    }

    server.listen(config.port, () => {
      logger.info(`API Server running on http://${config.host}:${config.port}`);
      logger.info(`Environment: ${config.nodeEnv}`);
    });
  } catch (error) {
    logger.error({ err: error }, "Failed to start application");
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on("SIGINT", async () => {
  logger.info("Shutting down gracefully...");
  server.close();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  logger.info("Shutting down gracefully...");
  server.close();
  process.exit(0);
});

process.on("uncaughtException", (error) => {
  logger.fatal({ err: error }, "Uncaught exception — application crashing");
  // Give logger time to flush before exiting
  setTimeout(() => process.exit(1), 500);
});

process.on("unhandledRejection", (reason, promise) => {
  console.log(reason);
  logger.error(
    {
      err: reason,
      promise: typeof promise === "object" ? "Promise" : promise,
    },
    "Unhandled rejection detected",
  );
  // Optional: In some critical apps you might want to exit, but here we'll just log
  // process.exit(1);
});

// Start the application
start();
