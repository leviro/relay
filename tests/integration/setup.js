import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { jest } from "@jest/globals";

/**
 * Integration tests run against a real database and a real Redis.
 *
 * Everything else in this suite mocks the data layer, which is fast and
 * catches logic errors — and cannot catch the class of bug that only exists
 * where the code meets the store: a unique index that does not do what the
 * code assumes, a `$facet` that returns a different shape from the stand-in, a
 * BullMQ job id that collides. A hand-written fake agrees with whatever the
 * code does, which is precisely why it cannot falsify it.
 *
 * `mongodb-memory-server` starts a real `mongod` per run, and `redis-server`
 * is started by `globalSetup` on a port of its own — never the developer's own
 * Redis, and never a database anything else is using. Nothing here can touch
 * real data.
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "integration-jwt-secret-at-least-32-characters!!";
process.env.SESSION_SECRET ||= "integration-session-secret-32-characters!!!";
process.env.ADMIN_USERNAME ||= "admin";
process.env.ADMIN_PASSWORD ||= "integration-password";
process.env.TELEGRAM_ENABLED = "false";
process.env.LOG_LEVEL ||= "fatal";

// Retry backoff, shrunk from five seconds to fifty milliseconds. The *policy*
// is what a test asserts — that a failed send is retried rather than dropped —
// and waiting out 5s + 10s + 20s + 40s to observe it would put a minute on the
// clock per assertion and time out before the last attempt. Anything checking
// the configured delay itself reads `config.queue.retryDelayMs`.
process.env.QUEUE_RETRY_DELAY_MS ||= "50";

/**
 * Everything this app writes goes into a throwaway directory.
 *
 * Without this, an upload test writes into the repository's own `uploads/` and
 * `gallery/` — the developer's actual media — and a cleanup test deletes from
 * them. `DATA_ROOT` exists for volume-mounted deployments and answers this too.
 * The path carries the worker id so two Jest workers cannot collide.
 */
const testDataRoot = path.join(
  os.tmpdir(),
  `leviro-relay-test-${process.env.JEST_WORKER_ID ?? "1"}`,
);
fs.rmSync(testDataRoot, { recursive: true, force: true });
for (const dir of ["data", "uploads", "gallery", "logs"]) {
  fs.mkdirSync(path.join(testDataRoot, dir), { recursive: true });
}
process.env.DATA_ROOT = testDataRoot;

afterAll(() => {
  fs.rmSync(testDataRoot, { recursive: true, force: true });
});

jest.setTimeout(60_000);
