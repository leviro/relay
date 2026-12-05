/**
 * Structured HTTP Request Logger & Correlation ID Middleware
 *
 * Replaces `morgan` so every HTTP request gets a validated `X-Request-Id`
 * correlation header, runs inside `AsyncLocalStorage`, and emits one structured
 * Pino JSON log line with latency and status code — honoring `LOG_LEVEL` and
 * redaction rules everywhere.
 */

import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import {
  getRequestContext,
  resolveRequestId,
  runWithRequestContext,
} from "../lib/requestContext.js";

const defaultLogger = createLogger("http");

/**
 * Build the HTTP logging + correlation middleware.
 *
 * @param {{logger?: {info: Function, warn: Function, error: Function}, skip?: (req: import("express").Request) => boolean}} [options]
 */
export function createHttpLogger(options = {}) {
  const log = options.logger ?? defaultLogger;
  const skip =
    options.skip ??
    ((req) =>
      config.nodeEnv === "test" ||
      req.path === "/health" ||
      req.path.startsWith("/health/"));

  return function httpLoggerMiddleware(req, res, next) {
    const requestId = resolveRequestId(req.get("x-request-id"));
    req.id = requestId;
    res.setHeader("X-Request-Id", requestId);

    const startedAt = process.hrtime.bigint();
    let logged = false;

    const record = (aborted) => {
      if (logged) return;
      logged = true;
      if (skip(req)) return;

      const durationMs =
        Math.round(Number(process.hrtime.bigint() - startedAt) / 1e4) / 100;
      const statusCode = res.statusCode;
      const ctx = getRequestContext() ?? { requestId };
      // Strip query parameters so tokens or PII in query strings never hit logs.
      const pathOnly = (req.originalUrl || req.url || "/").split("?")[0];
      const payload = {
        ...ctx,
        method: req.method,
        path: pathOnly,
        statusCode,
        durationMs,
        ip: req.ip || req.socket?.remoteAddress || null,
        ...(aborted ? { aborted: true } : {}),
      };

      if (statusCode >= 500) {
        log.error(payload, "HTTP request failed");
      } else if (statusCode >= 400) {
        log.warn(payload, "HTTP request rejected");
      } else {
        log.info(payload, "HTTP request completed");
      }
    };

    runWithRequestContext({ requestId }, () => {
      res.on("finish", () => record(false));
      res.on("close", () => {
        if (!res.writableEnded) record(true);
      });
      next();
    });
  };
}

export const httpLoggerMiddleware = createHttpLogger();

export default httpLoggerMiddleware;
