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

jest.setTimeout(60_000);
