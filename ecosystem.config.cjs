/**
 * PM2 process file for the production split topology: one API process, one
 * worker process — the same pair `npm start` runs, minus `concurrently`,
 * because PM2 *is* the process supervisor here.
 *
 * `.cjs`, not `.js`: the package is `"type": "module"` and PM2 loads its
 * config with `require()`, so a `.js` file would fail to parse.
 *
 * The port (and NODE_ENV) come from the real `.env` next to this file — the
 * same file the app itself reads — so PM2 and the app can never disagree
 * about where the server listens. PM2 evaluates this config when a start or
 * restart references it, so after editing `.env` run:
 *
 *   pm2 restart ecosystem.config.cjs --update-env
 *
 * Build the SPA before first start (PM2 does not run npm's prestart):
 *
 *   npm run build && pm2 start ecosystem.config.cjs
 *
 * Then `pm2 save` + `pm2 startup`, or nothing comes back after a reboot.
 */

const fs = require("node:fs");
const path = require("node:path");

/** The parsed `.env`, or `{}` on a box that hasn't created one yet. */
function readEnvFile() {
  try {
    return require("dotenv").parse(
      fs.readFileSync(path.join(__dirname, ".env")),
    );
  } catch {
    return {};
  }
}

const envFile = readEnvFile();

// Mirrors the default in src/lib/config.js, for a first boot without a .env.
const port = Number(envFile.PORT) || 3000;

// Production unless the .env explicitly says otherwise: NODE_ENV gates secret
// validation and error redaction, and a deploy that silently ran in
// development mode would skip both.
const nodeEnv = envFile.NODE_ENV || "production";

/**
 * Shared by both apps. `WORKER_MODE=separate` is forced rather than read:
 * this file *is* the separate topology — if `.env` said `single`, the API
 * would embed a second worker runtime and two Baileys sockets would fight
 * over one WhatsApp session, which is how sessions get invalidated.
 */
const sharedEnv = {
  NODE_ENV: nodeEnv,
  WORKER_MODE: "separate",
  PORT: String(port),
};

module.exports = {
  apps: [
    {
      name: "wa-scheduler-api",
      script: "src/index.js",
      cwd: __dirname,
      // Fork with a single instance on purpose. Cluster mode would break
      // Socket.io (no Redis adapter — the Pub/Sub bridge re-broadcasts worker
      // events through in-process `io.emit`) and duplicate the in-memory
      // connection/sync state each process keeps.
      exec_mode: "fork",
      instances: 1,
      // The process signals readiness only once Mongo is connected and the
      // HTTP server is actually listening (`process.send("ready")` in
      // src/index.js) — without this PM2 reports "online" the instant the
      // process spawns.
      wait_ready: true,
      listen_timeout: 15000,
      // Graceful drain: close HTTP + Socket.io before PM2 escalates to kill.
      kill_timeout: 15000,
      max_memory_restart: "512M",
      env: sharedEnv,
    },
    {
      name: "wa-scheduler-worker",
      script: "src/worker.js",
      cwd: __dirname,
      // Exactly one worker, always: it owns the Baileys socket, and two
      // processes on the same WhatsApp credentials desynchronize and
      // invalidate the session. Parallelism belongs to BullMQ concurrency,
      // not to process count.
      exec_mode: "fork",
      instances: 1,
      wait_ready: true,
      listen_timeout: 30000,
      // Long enough for the active send to finish and every queue to close;
      // shutdown waits for the in-flight job before exiting.
      kill_timeout: 60000,
      max_memory_restart: "512M",
      env: sharedEnv,
    },
  ],
};
