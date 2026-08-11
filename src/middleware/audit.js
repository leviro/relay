/**
 * Audit Middleware
 * Logs every request with key metadata to MongoDB AuditLog
 */

import { writeAudit } from "../models/AuditLog.js";

/**
 * Routes whose body is a credential from end to end — the current password and
 * the new one, nothing else. Per-key redaction would already cover them, but
 * "which fields were sent" is the entire audit value here, so the values are
 * never copied out of the request at all.
 */
const CREDENTIAL_PATHS = /^\/api\/auth\//;

/**
 * The field names, in order, with no values. Enough to tell a change-password
 * attempt from a change-username one in the log.
 *
 * @param {object} body
 * @returns {{fields: string[]}}
 */
function shapeOnly(body) {
  return { fields: Object.keys(body) };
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
      // Redaction is `writeAudit`'s job — every caller needs it, not just this
      // one. What is decided here is the narrower question of whether a body
      // is worth copying at all.
      details: {
        query:
          req.query && Object.keys(req.query).length ? req.query : undefined,
        body:
          req.body && Object.keys(req.body).length
            ? CREDENTIAL_PATHS.test(req.path)
              ? shapeOnly(req.body)
              : req.body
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
