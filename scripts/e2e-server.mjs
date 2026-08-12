/**
 * Boot the real API for an end-to-end run, on throwaway infrastructure.
 *
 * Playwright's `webServer` starts a command, not a module, so the databases
 * have to come up inside the same process that starts the app — the URI is
 * only known once `mongod` has picked a port, and there is no way to hand it
 * back to `webServer` afterwards.
 *
 * Three things this deliberately does not do:
 *
 *  - **It does not touch a developer's own data.** MongoDB is an ephemeral
 *    `mongodb-memory-server`, Redis is a private `redis-server` on a
 *    kernel-assigned port, and `DATA_ROOT` is a temporary directory that is
 *    removed on exit.
 *  - **It does not connect to WhatsApp.** `WORKER_MODE=separate` means the API
 *    process never loads Baileys, and no worker is started. Every screen that
 *    reports on the connection therefore shows it as disconnected, which is a
 *    real state the app has to render — not a mock of one.
 *  - **It does not invent credentials.** The admin account is seeded here with
 *    a password generated per run and printed nowhere; the E2E tests read it
 *    from the same module.
 */

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

/**
 * The admin account the specs sign in as.
 *
 * Supplied by `playwright.config.js`, which generates it once per run and
 * hands the same value to this process and to the workers. Generated rather
 * than fixed, and never written to a file: a checked-in E2E password is a
 * credential in the repository, and the fact that it is "only for tests" is
 * exactly what makes it get reused somewhere it is not.
 */
const adminUsername = process.env.E2E_ADMIN_USERNAME || "e2e-operator";
const adminPassword =
  process.env.E2E_ADMIN_PASSWORD ||
  `e2e-${crypto.randomBytes(18).toString("base64url")}`;

const PORT = Number(process.env.E2E_PORT || 4173);

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * Build the SPA before serving it.
 *
 * `src/index.js` serves `public/app` off disk, so without this a local
 * `npx playwright test` runs the *previous* build — and a change to a
 * component passes or fails according to a bundle that no longer matches the
 * source. That is the worst kind of green: it looks like the fix worked.
 *
 * CI already has an explicit build step before this runs, so there it is a
 * no-op costing about a second. Locally it is the difference between testing
 * the code and testing a memory of it.
 */
function buildClient() {
  return new Promise((resolve, reject) => {
    const child = spawn("npm", ["run", "build"], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`npm run build exited with ${code}`)),
    );
  });
}

async function startRedis() {
  const port = await freePort();
  const child = spawn(
    "redis-server",
    [
      "--port",
      String(port),
      "--save",
      "",
      "--appendonly",
      "no",
      "--bind",
      "127.0.0.1",
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("redis-server did not start in time")),
      15_000,
    );
    child.stdout.on("data", (chunk) => {
      if (String(chunk).includes("Ready to accept connections")) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`redis-server exited with ${code}`));
    });
  });
  return { port, stop: () => child.kill("SIGTERM") };
}

await buildClient();

const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "wa-scheduler-e2e-"));
for (const dir of ["data", "uploads", "gallery", "logs"]) {
  fs.mkdirSync(path.join(dataRoot, dir), { recursive: true });
}

const { MongoMemoryServer } = await import("mongodb-memory-server");
const mongo = await MongoMemoryServer.create();
const redis = await startRedis();

// `development`, not `test`. Under `NODE_ENV=test` the shared Redis client is
// deliberately lazy with no offline queue — a suite that never speaks to Redis
// should open no socket — so the very first command races the handshake and
// `ensureRedisCompatibility()` fails against a Redis that is perfectly up.
// That is a property of the test harness, not of the app, and an E2E run
// should not be testing it. `production` is not the answer either: it sets
// `Secure` on the session cookie, which a browser will not return over plain
// HTTP, so every spec would fail to stay signed in.
process.env.NODE_ENV = "development";
process.env.WORKER_MODE = "separate";
process.env.PORT = String(PORT);
process.env.HOST = "127.0.0.1";
process.env.APP_BASE_URL = `http://127.0.0.1:${PORT}`;
process.env.MONGODB_URI = mongo.getUri("wa-scheduler-e2e");
process.env.REDIS_HOST = "127.0.0.1";
process.env.REDIS_PORT = String(redis.port);
process.env.DATA_ROOT = dataRoot;
process.env.TELEGRAM_ENABLED = "false";
process.env.LOG_LEVEL = process.env.LOG_LEVEL || "fatal";
process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");
process.env.ADMIN_USERNAME = adminUsername;
process.env.ADMIN_PASSWORD = adminPassword;
// The retry that the app performs on a refused Redis is the wrong behaviour
// here: this Redis is up, and the test-mode client is lazy.
delete process.env.REDIS_PASSWORD;

function shutdown() {
  redis.stop();
  mongo.stop().catch(() => {});
  fs.rmSync(dataRoot, { recursive: true, force: true });
}
process.on("exit", shutdown);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    shutdown();
    process.exit(0);
  });
}

// The real entry point, which connects, seeds the admin from the environment,
// and listens. Imported rather than reimplemented, so an E2E run exercises the
// same start-up path a deployment does.
await import("../src/index.js");

/**
 * A second operator, for the specs that sign in for real.
 *
 * The login limiter counts against `(ip, username)` and allows five attempts
 * per fifteen minutes. Every spec comes from the same address, so one shared
 * account means the sixth sign-in of the run is a 429 — and the failure reads
 * as "login is broken" rather than "the limiter is working". The specs that
 * exercise the login *form* therefore use their own account, and everything
 * else reuses a stored session, which is what a browser does anyway.
 *
 * Raising or resetting the limiter instead would mean the E2E suite running
 * against a wall production does not have.
 */
const authSpecUsername = process.env.E2E_AUTH_USERNAME;
const authSpecPassword = process.env.E2E_AUTH_PASSWORD;
if (authSpecUsername && authSpecPassword) {
  const mongoose = (await import("mongoose")).default;
  const deadline = Date.now() + 60_000;
  while (mongoose.connection.readyState !== 1 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const { AdminUser } = await import("../src/models/AdminUser.js");
  const { hashPassword } = await import("../src/services/auth.js");
  await AdminUser.updateOne(
    { username: authSpecUsername },
    { $set: { passwordHash: await hashPassword(authSpecPassword) } },
    { upsert: true },
  );
}
