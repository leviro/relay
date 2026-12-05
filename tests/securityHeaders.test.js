import fs from "node:fs";
import path from "node:path";
import { jest } from "@jest/globals";
import request from "supertest";

jest.unstable_mockModule("../src/services/sessionVersion.js", () => ({
  isSessionCurrent: jest.fn(async () => true),
  revokeSessions: jest.fn(async () => {}),
}));

jest.unstable_mockModule("../src/models/AuditLog.js", () => ({
  writeAudit: jest.fn(async () => {}),
  AuditLog: {},
}));

const { config } = await import("../src/lib/config.js");
const { INTERNAL_HEADER_VALUE } = await import(
  "../src/middleware/internalOnly.js"
);
const {
  apiRateLimiter,
  loginAccountRateLimiter,
  loginIpRateLimiter,
  loginRateLimiter,
  strictRateLimiter,
} = await import("../src/middleware/auth.js");
const { generateToken } = await import("../src/services/auth.js");
const { createApp } = await import("../src/app.js");

describe("security headers, caching, upload serving, and query sanitization", () => {
  const { app } = createApp();
  const validToken = generateToken({
    userId: "507f1f77bcf86cd799439011",
    username: "admin",
    sv: 0,
  });

  afterAll(async () => {
    for (const limiter of [
      loginIpRateLimiter,
      loginAccountRateLimiter,
      loginRateLimiter,
      apiRateLimiter,
      strictRateLimiter,
    ]) {
      limiter?.store?.shutdown?.();
    }
    const queues = await Promise.all([
      import("../src/queues/messageQueue.js"),
      import("../src/queues/commandQueue.js"),
      import("../src/queues/telegramQueue.js"),
      import("../src/queues/backupQueue.js"),
      import("../src/queues/webhookQueue.js"),
    ]);
    await Promise.all([
      queues[0].closeMessageQueue().catch(() => {}),
      queues[1].closeCommandQueue().catch(() => {}),
      queues[2].closeTelegramQueue().catch(() => {}),
      queues[3].closeBackupQueue().catch(() => {}),
      queues[4].closeWebhookQueue().catch(() => {}),
    ]);
    const { redisConnection } = await import("../src/config/redis.js");
    if (redisConnection.status !== "end") {
      await redisConnection.quit().catch(() => {});
    }
  });

  test("sets Permissions-Policy and hardened CSP directives", async () => {
    const res = await request(app).get("/health/live");

    expect(res.status).toBe(200);
    expect(res.headers["permissions-policy"]).toBe(
      "camera=(), microphone=(), geolocation=()",
    );
    expect(res.headers["content-security-policy"]).toContain(
      "object-src 'none'",
    );
    expect(res.headers["content-security-policy"]).toContain("base-uri 'self'");
    expect(res.headers["content-security-policy"]).toContain(
      "frame-ancestors 'none'",
    );
  });

  test("sets private, no-store Cache-Control on /api endpoints", async () => {
    const res = await request(app)
      .get("/api/auth/csrf")
      .set("X-Requested-With", INTERNAL_HEADER_VALUE);

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.headers.pragma).toBe("no-cache");
  });

  test("strips operator keys from req.query without crashing on Express 5 getter", async () => {
    const res = await request(app)
      .get("/api/auth/csrf?%24ne=1&nested.key=2&safe=ok")
      .set("X-Requested-With", INTERNAL_HEADER_VALUE);

    expect(res.status).toBe(200);
  });

  test("serves authenticated /uploads as no-store attachment with nosniff", async () => {
    fs.mkdirSync(config.uploadsDir, { recursive: true });
    const fileName = "security-test-upload.html";
    const filePath = path.join(config.uploadsDir, fileName);
    fs.writeFileSync(filePath, "<script>alert(1)</script>", "utf8");

    try {
      const unauth = await request(app).get(`/uploads/${fileName}`);
      expect(unauth.status).toBe(401);

      const auth = await request(app)
        .get(`/uploads/${fileName}`)
        .set("Authorization", `Bearer ${validToken}`);
      expect(auth.status).toBe(200);
      expect(auth.headers["content-disposition"]).toBe("attachment");
      expect(auth.headers["cache-control"]).toBe("private, no-store");
      expect(auth.headers["x-content-type-options"]).toBe("nosniff");
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });
});
