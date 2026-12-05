import crypto from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end, against the real server in a real browser.
 *
 * This is the only layer that can answer "does the thing actually work when a
 * person uses it" — the SPA bundle, the CSRF double-submit, the cookie, the
 * router and the API all at once. The Jest layers each hold one of those still
 * while testing another.
 *
 * `scripts/e2e-server.mjs` brings up an ephemeral MongoDB and Redis and starts
 * `src/index.js` unchanged. Nothing connects to WhatsApp: `WORKER_MODE=separate`
 * means the API process never loads Baileys and no worker runs, so every screen
 * renders the disconnected state — which is a state the app has to handle
 * correctly anyway, and is the honest one for a machine with no paired phone.
 */

const PORT = Number(process.env.E2E_PORT || 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;

/** Where `auth.setup.js` leaves the signed-in session. Mirrors `e2e/fixtures.js`. */
const STORAGE_STATE = "test-results/.auth/operator.json";

/**
 * The container ships Chromium at `PLAYWRIGHT_BROWSERS_PATH`, and a
 * `@playwright/test` upgrade can want a build number that image does not have.
 * This is the escape hatch; on a CI runner `playwright install` provides it and
 * the variable is unset.
 */
const chromium = process.env.PLAYWRIGHT_CHROMIUM_PATH
  ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } }
  : {};

/**
 * The operator account for this run, generated here and nowhere else.
 *
 * This module is loaded once, in the runner process, before any worker or the
 * web server exists — so setting it on `process.env` here is what gets the
 * same value to the server (via `webServer.env`) and to the specs (workers
 * inherit the runner's environment). Generated rather than checked in: an E2E
 * password in the repository is a credential in the repository, and "it is
 * only for tests" is exactly what makes one get reused somewhere it is not.
 */
const generated = () => `e2e-${crypto.randomBytes(18).toString("base64url")}`;
process.env.E2E_ADMIN_USERNAME ||= "e2e-operator";
process.env.E2E_ADMIN_PASSWORD ||= generated();
// A second account, only for the specs that exercise the login form. See
// `e2e/fixtures.js` — the limiter is keyed on `(ip, username)`.
process.env.E2E_AUTH_USERNAME ||= "e2e-auth";
process.env.E2E_AUTH_PASSWORD ||= generated();

export default defineConfig({
  testDir: "./e2e",
  // Serial: one server, one database, and specs that sign in and out of the
  // same account. Parallelism here would buy seconds and cost determinism.
  workers: 1,
  fullyParallel: false,
  // A `.only` left in a spec silently skips everything else; on CI that is a
  // green run that tested one thing.
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }]]
    : [["list"]],

  use: {
    baseURL: BASE_URL,
    // Kept only for a failure: a trace for every passing test is hundreds of
    // megabytes of artifact nobody opens.
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },

  projects: [
    {
      // Signs in once and saves the session; everything below depends on it.
      name: "setup",
      testMatch: /auth\.setup\.js/,
      use: { ...devices["Desktop Chrome"], ...chromium },
    },
    {
      // The login form itself, which has to start signed out.
      name: "auth",
      testMatch: /auth\.spec\.js/,
      use: {
        ...devices["Desktop Chrome"],
        ...chromium,
        storageState: { cookies: [], origins: [] },
      },
    },
    {
      name: "chromium",
      testIgnore: /auth\.(setup|spec)\.js/,
      dependencies: ["setup"],
      use: {
        ...devices["Desktop Chrome"],
        ...chromium,
        storageState: STORAGE_STATE,
      },
    },
    {
      // Touch-capable mobile Chromium project exercising core dashboard flows
      // alongside the 320px/360px LTR+RTL overflow sweep in `e2e/layout.spec.js`.
      name: "mobile-chromium",
      testMatch: /dashboard\.spec\.js/,
      dependencies: ["setup"],
      use: {
        ...devices["Pixel 5"],
        ...chromium,
        storageState: STORAGE_STATE,
      },
    },
  ],

  webServer: {
    command: "node scripts/e2e-server.mjs",
    url: `${BASE_URL}/health/ready`,
    // Never reuse: a server left over from a previous run has a different
    // database and a different generated admin password, and the failure reads
    // as "login is broken".
    reuseExistingServer: false,
    timeout: 120_000,
    // Playwright SIGKILLs the server's process group by default, and a
    // SIGKILLed process runs no `exit` handler — so `scripts/e2e-server.mjs`
    // never got to remove the temporary `DATA_ROOT` it had created, and every
    // run left one behind in `/tmp` holding whatever the upload specs wrote.
    // Twenty-eight of them had accumulated before anyone looked. It shuts down
    // in well under a second; the timeout is only there so a hung server still
    // gets killed rather than hanging the run.
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    stdout: "pipe",
    stderr: "pipe",
    env: {
      E2E_PORT: String(PORT),
      E2E_ADMIN_USERNAME: process.env.E2E_ADMIN_USERNAME,
      E2E_ADMIN_PASSWORD: process.env.E2E_ADMIN_PASSWORD,
      E2E_AUTH_USERNAME: process.env.E2E_AUTH_USERNAME,
      E2E_AUTH_PASSWORD: process.env.E2E_AUTH_PASSWORD,
    },
  },
});
