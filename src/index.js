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

import { initDatabase } from "./database/index.js";
import { ensureAdminExists } from "./services/auth.js";
import { initWebSocket } from "./websocket/index.js";
import { initWhatsApp } from "./services/whatsapp.js";
import { startScheduler } from "./services/scheduler.js";
import { startQueueProcessor } from "./services/queue.js";
import { logger } from "./lib/logger.js";
import { config } from "./lib/config.js";

// Security middleware
import { sanitizeBody } from "./middleware/sanitize.js";

// Routes
import authRoutes from "./routes/auth.js";
import dashboardRoutes from "./routes/dashboard.js";
import sessionRoutes from "./routes/session.js";
import contactsRoutes from "./routes/contacts.js";
import templatesRoutes from "./routes/templates.js";
import calendarRoutes from "./routes/calendar.js";
import apiRoutes from "./routes/api.js";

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

// Routes
app.use("/auth", authRoutes);
app.use("/session", sessionRoutes);
app.use("/contacts", contactsRoutes);
app.use("/templates", templatesRoutes);
app.use("/calendar", calendarRoutes);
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
    logger.info("Starting WhatsApp Scheduler...");

    // Clean old log files (older than 30 days)
    const { cleanOldLogs } = await import("./lib/logger.js");
    cleanOldLogs(30);

    // Initialize database
    await initDatabase();
    logger.info("Database initialized");

    // Ensure admin user exists
    await ensureAdminExists();
    logger.info("Admin user ensured");

    // Initialize WebSocket server
    const wss = initWebSocket(server);
    logger.info("WebSocket server initialized");

    // Initialize WhatsApp connection
    await initWhatsApp(wss);
    logger.info("WhatsApp service initialized");

    // Start scheduler worker
    startScheduler();
    logger.info("Scheduler worker started");

    // Start queue processor
    startQueueProcessor();
    logger.info("Queue processor started");

    // Start HTTP server
    server.listen(config.port, () => {
      logger.info(`Server running on http://${config.host}:${config.port}`);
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
  logger.error({ err: error }, "Uncaught exception");
  process.exit(1);
});

process.on("unhandledRejection", (reason, promise) => {
  logger.error(
    { err: reason, promise: String(promise) },
    "Unhandled rejection",
  );
});

// Start the application
start();
