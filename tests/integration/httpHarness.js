import { randomBytes } from "node:crypto";
import request from "supertest";
import { startMongo } from "./harness.js";

/**
 * The real Express app, over a real MongoDB, with a real cookie jar.
 *
 * This is the only place in the suite where the middleware *order* is
 * exercised, and that order is load-bearing: CSRF runs for everything except
 * `/api/v1/*`, `internalOnly` rejects anything without `X-Requested-With`
 * except the four mounts placed ahead of it, and the bulk body parser is
 * mounted on five paths ahead of the 256 KB global one. An assembled-in-the-
 * test lookalike would agree with itself while production drifted, so
 * `createApp()` is imported and used unchanged.
 *
 * Nothing here reaches WhatsApp, Telegram, Redis or the network. The worker
 * boundary is a BullMQ queue, so the queue modules are the thing to double —
 * see `stubQueues()` in each suite that needs it.
 */

/**
 * What the SPA puts on every request, and what `internalOnly` demands.
 *
 * Note the value: not `XMLHttpRequest`, which is the conventional one and what
 * a reasonable person writes from memory, but this app's own marker. A request
 * without it is answered **404**, not 403 — the internal surface does not
 * confirm that it exists.
 */
export const INTERNAL_HEADER = ["X-Requested-With", "leviro-relay-spa"];

/**
 * A supertest agent against the real app, plus the MongoDB behind it.
 *
 * @returns {Promise<{agent: import("supertest").Agent, app: import("express").Express, stop: () => Promise<void>}>}
 */
export async function startHttpApp() {
  const mongo = await startMongo();
  // Imported after mongoose is connected, because several route modules build
  // models at import time.
  const { createApp } = await import("../../src/app.js");
  const { app } = createApp();

  return {
    app,
    /**
     * A fresh browser: its own cookie jar, sharing the app.
     *
     * One agent for a whole file would carry the previous test's session
     * cookie into the next one, and a test asserting that a forged token is
     * refused would pass on the *valid* cookie still in the jar — a green
     * assertion about the opposite of what it claims. Per test, always.
     */
    newAgent: () => request.agent(app),
    /**
     * Shut down everything `createApp()` started, not only MongoDB.
     *
     * `createApp()` imports the route modules, which import all five BullMQ
     * queues, and each one opens its own ioredis connection. `src/index.js`
     * closes the five on shutdown; this harness closed none, and the result
     * was a Jest that ran every test, printed its summary and then sat there
     * for ever.
     *
     * It stayed invisible for a specific reason: under `NODE_ENV=test` the
     * shared client is lazy and gives up on a refused connection immediately,
     * so on a machine with nothing on port 6379 those connections never
     * establish and never become handles. **CI has one** — the integration job
     * installs `redis-server` with apt, and apt starts it — so there the
     * connections succeed, stay open, and hold the process. Reproducing it
     * locally takes one `redis-server --port 6379`.
     *
     * Every close is caught: a queue whose connection never came up rejects,
     * and a failure to tidy up must not be reported as a failing suite.
     */
    async stop() {
      const queues = await Promise.all([
        import("../../src/queues/messageQueue.js"),
        import("../../src/queues/commandQueue.js"),
        import("../../src/queues/telegramQueue.js"),
        import("../../src/queues/backupQueue.js"),
        import("../../src/queues/webhookQueue.js"),
      ]);
      await Promise.all([
        queues[0].closeMessageQueue().catch(() => {}),
        queues[1].closeCommandQueue().catch(() => {}),
        queues[2].closeTelegramQueue().catch(() => {}),
        queues[3].closeBackupQueue().catch(() => {}),
        queues[4].closeWebhookQueue().catch(() => {}),
      ]);

      const { redisConnection } = await import("../../src/config/redis.js");
      if (redisConnection.status !== "end") {
        await redisConnection.quit().catch(() => {});
      }

      await mongo.stop();
    },
  };
}

/** The session cookie's name, so a test never has to guess it. */
export const AUTH_COOKIE = "auth_token";

/**
 * The `Set-Cookie` header for the session cookie, if the response set one.
 *
 * @param {import("supertest").Response} res
 * @returns {string|undefined}
 */
export function sessionCookie(res) {
  return (res.headers["set-cookie"] ?? []).find((cookie) =>
    cookie.startsWith(`${AUTH_COOKIE}=`),
  );
}

/**
 * Fetch a CSRF token and return the header pair that satisfies it.
 *
 * The token arrives as a readable `XSRF-TOKEN` cookie and has to be echoed in
 * a header; that double-submit is the check. The agent already holds the
 * cookie, so only the header has to be built.
 *
 * @param {import("supertest").Agent} agent
 * @returns {Promise<string>}
 */
export async function csrfToken(agent) {
  const res = await agent.get("/api/auth/csrf").set(...INTERNAL_HEADER);
  const cookies = res.headers["set-cookie"] ?? [];
  const xsrf = cookies
    .map((cookie) => /(?:^|;\s*)XSRF-TOKEN=([^;]+)/.exec(cookie)?.[1])
    .find(Boolean);
  if (!xsrf) throw new Error("No XSRF-TOKEN cookie was issued");
  return decodeURIComponent(xsrf);
}

/**
 * A request builder that carries everything a browser would.
 *
 * @param {import("supertest").Agent} agent
 * @returns {Promise<(method: string, url: string) => import("supertest").Test>}
 */
export async function browser(agent) {
  const token = await csrfToken(agent);
  return (method, url) =>
    agent[method](url)
      .set(...INTERNAL_HEADER)
      .set("X-CSRF-Token", token);
}

/**
 * Create the admin account the login tests sign in as.
 *
 * Deliberately not `ensureAdminExists()`: that reads the configured password
 * out of the environment, and a test that asserted a login succeeded would
 * then be asserting something about `.env` rather than about the code.
 *
 * @param {object} [overrides]
 * @returns {Promise<{username: string, password: string, user: object}>}
 */
let adminCounter = 0;
/**
 * A per-file prefix, so two suites cannot mint the same operator name.
 *
 * The counter alone is not enough, and the way it fails is invisible until it
 * isn't: **each Jest test file gets its own module registry**, so
 * `adminCounter` restarts at 1 in every file while the rate limiter it exists
 * to dodge is one in-memory store shared by the whole process. Two files
 * therefore both create `operator-1`, both sign in as it, and the second one
 * to run inherits the first one's spent attempts.
 *
 * With two suites logging in a handful of times each that never surfaced.
 * With a suite that signs in once per test — `campaignHttp` does, 28 times —
 * every name up to `operator-28` is at the limit before the next file starts,
 * and it fails with a 429 in `beforeEach`. It reproduces only when the busy
 * file runs first, which is why it appeared on CI and not here.
 */
const RUN_PREFIX = randomBytes(4).toString("hex");

export async function createAdmin(overrides = {}) {
  const { AdminUser } = await import("../../src/models/AdminUser.js");
  // The service's own hasher, not a second one: a fixture that hashed with
  // different parameters would prove the login endpoint can verify a hash this
  // file produced, which is not the question.
  const { hashPassword } = await import("../../src/services/auth.js");

  // A distinct name per test, because the login limiter counts against
  // `(ip, username)` and every request in a suite comes from the same address.
  // Sharing one name would have the fifth test in a file rate-limited by the
  // first four — and resetting the limiter instead would mean the suite
  // running against a limiter that production does not have.
  adminCounter += 1;
  const username =
    overrides.username ?? `operator-${RUN_PREFIX}-${adminCounter}`;
  const password = overrides.password ?? "correct-horse-battery-staple";
  const user = await AdminUser.create({
    username,
    passwordHash: await hashPassword(password),
    ...overrides.fields,
  });

  return { username, password, user };
}

/**
 * Sign in and leave the session cookie on the agent.
 *
 * @param {import("supertest").Agent} agent
 * @param {{username: string, password: string}} credentials
 */
export async function login(agent, credentials) {
  const send = await browser(agent);
  const res = await send("post", "/api/auth/login").send({
    username: credentials.username,
    password: credentials.password,
  });
  if (res.status !== 200) {
    throw new Error(`Login failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res;
}

export default { startHttpApp, browser, csrfToken, createAdmin, login };
