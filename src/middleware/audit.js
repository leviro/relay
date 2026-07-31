/**
 * Audit Middleware
 * Logs every request with key metadata to MongoDB AuditLog
 */

import { writeAudit } from "../models/AuditLog.js";

// Fields to scrub from request bodies (never log these)
const SENSITIVE_FIELDS = new Set([
  "password",
  "token",
  "secret",
  "csrf",
  "_csrf",
  "authorization",
  "cookie",
  "sessionid",
  "jwt",
]);

function scrub(obj, maxDepth = 2) {
  if (!obj || typeof obj !== "object" || maxDepth < 0) return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_FIELDS.has(k.toLowerCase())) {
      out[k] = "[REDACTED]";
    } else if (typeof v === "object" && v !== null) {
      out[k] = scrub(v, maxDepth - 1);
    } else {
      // Truncate very long strings
      out[k] =
        typeof v === "string" && v.length > 500 ? `${v.slice(0, 500)}…` : v;
    }
  }
  return out;
}

/** Infer category from URL */
function inferCategory(url) {
  if (url.startsWith("/auth")) return "auth";
  if (url.startsWith("/campaign")) return "campaign";
  if (url.startsWith("/api/templates") || url.startsWith("/templates"))
    return "template";
  if (url.startsWith("/contacts")) return "contacts";
  if (url.startsWith("/settings")) return "settings";
  if (url.startsWith("/compose") || url.match(/^\/\s*$/)) return "compose";
  if (url.startsWith("/queue")) return "queue";
  return "system";
}

/** Infer action label from method + url */
function inferAction(method, url) {
  const clean = url.split("?")[0].replace(/\/[0-9a-f]{24}/g, "/:id");
  return `${method.toLowerCase()}:${clean}`;
}

/**
 * Express middleware — logs every mutating request (POST, PUT, PATCH, DELETE)
 * and any request that gets a non-2xx response.
 * Read-only GETs for pages are skipped to avoid noise.
 */
export function auditMiddleware(req, res, next) {
  // Skip static assets and read-only GETs (pages) — only track actions
  if (req.method === "GET" && !req.path.startsWith("/api")) {
    return next();
  }
  // Skip Socket.io polling
  if (req.path.startsWith("/socket.io")) return next();

  const startedAt = Date.now();

  res.on("finish", () => {
    const duration = Date.now() - startedAt;
    const statusCode = res.statusCode;
    const result =
      statusCode >= 500 ? "failure" : statusCode >= 400 ? "warning" : "success";

    const entry = {
      user: req.user?.username || req.session?.user?.username || "anonymous",
      role: req.user?.role || "user",
      action: inferAction(req.method, req.originalUrl),
      category: inferCategory(req.originalUrl),
      result,
      method: req.method,
      url: req.originalUrl,
      statusCode,
      ip: req.ip || req.socket?.remoteAddress || "unknown",
      userAgent: req.get("user-agent") || "",
      duration,
      details: {
        query:
          req.query && Object.keys(req.query).length
            ? scrub(req.query)
            : undefined,
        body:
          req.body && Object.keys(req.body).length
            ? scrub(req.body)
            : undefined,
        params:
          req.params && Object.keys(req.params).length ? req.params : undefined,
        fileCount: req.files?.length || (req.file ? 1 : 0) || undefined,
      },
    };

    writeAudit(entry); // fire-and-forget
  });

  next();
}

/**
 * Explicit audit helper — call this inside controllers for business events
 * e.g. auditAction(req, 'campaign.queued', { campaignId, recipients })
 */
export async function auditAction(
  req,
  action,
  details = {},
  result = "success",
) {
  await writeAudit({
    user: req?.user?.username || "system",
    action,
    category: inferCategory(req?.originalUrl || ""),
    result,
    method: req?.method,
    url: req?.originalUrl,
    ip: req?.ip,
    userAgent: req?.get?.("user-agent"),
    details,
  });
}
