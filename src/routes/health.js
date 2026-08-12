/**
 * Health endpoints, for orchestrators rather than people.
 *
 * Unauthenticated on purpose — Docker's health check, a Kubernetes probe and a
 * load balancer have no session — and mounted ahead of `internalOnly` and the
 * audit log for the same reason `/api/media` is: they cannot send
 * `X-Requested-With`, and a probe every ten seconds would otherwise be most of
 * what the audit collection contains.
 *
 * Being unauthenticated is why the payload is booleans and nothing else. A
 * failing check says *that* MongoDB is unreachable, never the connection
 * string, the driver's message or the server version; the operator reads the
 * reason in the logs, where it is already recorded.
 *
 * See services/health.js for why these are three answers and not one.
 */

import { Router } from "express";
import { checkReadiness, readWorkerHeartbeat } from "../services/health.js";

const router = Router();

/** Flipped by the API's shutdown handler so probes stop claiming readiness. */
let shuttingDown = false;

export function markShuttingDown() {
  shuttingDown = true;
}

/** Probes must never be served from a cache, anyone's. */
router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

/**
 * GET /health/live — is this process running?
 *
 * Deliberately checks nothing external. A liveness failure means "restart me",
 * and restarting cannot fix a database that is down — it only turns one
 * outage into a crash loop.
 */
router.get("/live", (_req, res) => {
  res
    .status(200)
    .json({ status: "ok", uptimeSeconds: Math.floor(process.uptime()) });
});

/**
 * GET /health/ready — can this process serve a request?
 */
router.get("/ready", async (_req, res) => {
  if (shuttingDown) {
    return res.status(503).json({ status: "shutting_down" });
  }
  const { ready, checks } = await checkReadiness();
  return res.status(ready ? 200 : 503).json({
    status: ready ? "ok" : "unavailable",
    checks: {
      mongo: checks.mongo.ok ? "ok" : "unavailable",
      redis: checks.redis.ok ? "ok" : "unavailable",
    },
  });
});

/**
 * GET /health/worker — is anything draining the queues?
 *
 * Separate from readiness because the API is genuinely fine without a worker;
 * it just cannot send anything. Removing the dashboard from the load balancer
 * would hide the one screen that shows the problem.
 */
router.get("/worker", async (_req, res) => {
  const heartbeat = await readWorkerHeartbeat();
  return res.status(heartbeat.alive ? 200 : 503).json({
    status: heartbeat.alive ? "ok" : "stale",
    lastSeenAt: heartbeat.lastSeenAt,
    ageMs: heartbeat.ageMs,
  });
});

export default router;
