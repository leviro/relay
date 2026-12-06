/**
 * The Express application.
 *
 * Split out of `index.js` so the HTTP surface can be constructed without
 * opening a socket, connecting to MongoDB, starting Socket.IO or subscribing to
 * Redis — which is what makes it testable. `index.js` keeps everything about
 * the *process*: the lifecycle, the realtime bridge and the shutdown path.
 *
 * The order of what follows is load-bearing and is documented in CLAUDE.md:
 * helmet -> cors -> body parsers -> cookie-parser -> sanitizeBody -> CSRF
 * (skipped for `/api/v1/*`) -> audit -> routes. Several mounts sit deliberately
 * *ahead* of a gate — `/api/media`, the Drive OAuth callback, `/health`,
 * `/share-target` — and each says why at the mount.
 */

import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import csrf from "@dr.pogodin/csurf";
import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";

import { config } from "./lib/config.js";
import { logger } from "./lib/logger.js";
import { auditMiddleware } from "./middleware/audit.js";
import { apiRateLimiter, requireAuth } from "./middleware/auth.js";
import { httpLoggerMiddleware } from "./middleware/httpLogger.js";
import { internalOnly } from "./middleware/internalOnly.js";
import { responseEnvelope } from "./middleware/responseEnvelope.js";
import { sanitizeBody, sanitizeQuery } from "./middleware/sanitize.js";
import { isPermittedOrigin } from "./middleware/socketAuth.js";
import apiRoutes, { tokenRoutes } from "./routes/api.js";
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
import healthRoutes from "./routes/health.js";
import mediaRoutes from "./routes/media.js";
import notificationsRoutes from "./routes/notifications.js";
import sessionRoutes from "./routes/session.js";
import telegramRoutes from "./routes/telegram.js";
import templatesRoutes from "./routes/templates.js";
import templatesMgRoutes from "./routes/templatesMg.js";
import webhooksRoutes from "./routes/webhooks.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Exact origins allowed to make credentialed cross-origin requests, HTTP and
 * WebSocket alike.
 *
 * `config.host` used to be listed here, but it is a hostname ("localhost",
 * "0.0.0.0") — never a full origin — so in production the allowlist could
 * only ever fail closed. `appBaseUrl` is the real externally reachable origin
 * and is already configured for the Google OAuth redirect.
 *
 * In development the list is empty. CORS and the socket guard then allow
 * only loopback and private-LAN origins, so a Vite server on any port can
 * connect without reflecting an arbitrary public Origin.
 *
 * Exported because Socket.IO enforces the same list, from `index.js`.
 */
export const socketOrigins = config.isProd
  ? [config.appBaseUrl, config.extraAllowedOrigin].filter(Boolean)
  : [];

/**
 * Build the Express app and the HTTP server that will carry it.
 *
 * Nothing here reaches the network or the database, so a test can mount the
 * real middleware stack — CSRF, the body limits, `internalOnly`, the audit log
 * — rather than a second one assembled to resemble it.
 *
 * @returns {{app: import("express").Express, server: import("node:http").Server}}
 */
export function createApp() {
  const app = express();
  const server = createServer(app);

  // Respect the real client IP only from explicitly trusted proxy hops. This is
  // required for per-client login throttling when deployed behind nginx/CDNs.
  app.set("trust proxy", config.trustProxy);

  // Assign/echo X-Request-Id, bind AsyncLocalStorage context, and emit one
  // structured Pino log per HTTP request (replacing morgan).
  app.use(httpLoggerMiddleware);

  // Security middleware
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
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
  app.use((_req, res, next) => {
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()",
    );
    next();
  });
  app.use(compression());

  app.use(
    cors({
      origin(origin, callback) {
        callback(null, isPermittedOrigin(origin, socketOrigins));
      },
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

  // Input sanitization (NoSQL operator & prototype-pollution stripping)
  app.use(sanitizeBody());
  app.use(sanitizeQuery());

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

  // One ceiling in front of every route that otherwise has none. Health
  // probes stay outside it: a liveness check that answers 429 restarts a
  // healthy process. The limiter is skipped when NODE_ENV is test.
  app.use("/api", apiRateLimiter);
  app.use("/docs", apiRateLimiter);

  // Static files. `../public` is the *code* — the built SPA and its assets —
  // and is correctly derived from this file's location.
  app.use(express.static(path.join(__dirname, "../public")));
  /**
   * Uploaded media, from `config.uploadsDir`.
   *
   * Not `__dirname + "/../uploads"`, which is where this pointed: that is the
   * code tree, so with `DATA_ROOT` set every file the app had just written
   * answered 404 from the very URL the app hands out. The write and the read
   * have to name the same directory, and `config.uploadsDir` is the one that
   * moves with `DATA_ROOT`.
   */
  app.use(
    "/uploads",
    apiRateLimiter,
    requireAuth,
    express.static(config.uploadsDir, {
      dotfiles: "deny",
      index: false,
      setHeaders(res) {
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("Content-Disposition", "attachment");
        res.setHeader("X-Content-Type-Options", "nosniff");
      },
    }),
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
  // Prevent shared proxies and browser history caches from retaining
  // authenticated JSON responses; `/api/media` sits above this mount so
  // gallery items and avatars use private ETag-revalidated caching instead.
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Pragma", "no-cache");
    next();
  });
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
  app.get("/{*splat}", apiRateLimiter, (_req, res) => {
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
        config.nodeEnv === "production"
          ? "Internal server error"
          : error.message,
    });
  });
  return { app, server };
}

export default createApp;
