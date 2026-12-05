/**
 * Jest Test Setup
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { jest } from "@jest/globals";

// Pin timezone for deterministic date formatting/scheduling assertions.
process.env.TZ = "UTC";

// Set test environment variables
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-jwt-secret-for-testing-purposes-32chars";
process.env.SESSION_SECRET = "test-session-secret-for-testing-32chars";
process.env.ADMIN_USERNAME = "admin";
process.env.ADMIN_PASSWORD = "testpassword";
process.env.TELEGRAM_ENABLED = "false";

/**
 * Everything a unit test writes goes into a throwaway directory.
 *
 * The integration project has done this from the start; this project had not,
 * because almost every suite here mocks `config` outright and names its own
 * `/tmp` path. "Almost" is the problem — a suite exercising a real writer
 * against the real `config` creates `data/`, `uploads/`, `gallery/` and
 * `logs/` in the checked-out tree, which is the developer's own media and the
 * one place a state directory must never appear.
 *
 * Worker-scoped, so parallel workers cannot collide, and prefixed differently
 * from the integration project's root so a full `npm test` cannot have one
 * project's teardown delete the other's directory.
 */
const unitDataRoot = path.join(
  os.tmpdir(),
  `leviro-relay-unit-${process.env.JEST_WORKER_ID ?? "1"}`,
);
fs.mkdirSync(unitDataRoot, { recursive: true });
process.env.DATA_ROOT = unitDataRoot;

afterAll(() => {
  fs.rmSync(unitDataRoot, { recursive: true, force: true });
});

// Quiet by default. Tests deliberately provoke the error paths, so at `info`
// every run prints hundreds of lines describing behaviour that is being
// asserted — and a real failure scrolls off the top of a CI log. `||=` rather
// than `=`, so `LOG_LEVEL=debug npm test` still works when debugging one.
process.env.LOG_LEVEL ||= "fatal";

// Global test timeout
jest.setTimeout(30000);
