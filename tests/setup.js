/**
 * Jest Test Setup
 */

import { jest } from "@jest/globals";

// Set test environment variables
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-jwt-secret-for-testing-purposes-32chars";
process.env.SESSION_SECRET = "test-session-secret-for-testing-32chars";
process.env.ADMIN_USERNAME = "admin";
process.env.ADMIN_PASSWORD = "testpassword";
process.env.TELEGRAM_ENABLED = "false";

// Quiet by default. Tests deliberately provoke the error paths, so at `info`
// every run prints hundreds of lines describing behaviour that is being
// asserted — and a real failure scrolls off the top of a CI log. `||=` rather
// than `=`, so `LOG_LEVEL=debug npm test` still works when debugging one.
process.env.LOG_LEVEL ||= "fatal";

// Global test timeout
jest.setTimeout(30000);
