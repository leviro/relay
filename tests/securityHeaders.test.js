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

const mockGalleryRecord = jest.fn();
jest.unstable_mockModule("../src/services/gallery.js", () => ({
  mediaTypeOf: jest.fn(() => "image"),
  galleryFilePath: (storedName) => path.join(config.galleryDir, storedName),
  getGalleryQuotaBytes: jest.fn(async () => 0),
  getGalleryTotals: jest.fn(async () => ({ count: 0, bytes: 0 })),
  getGalleryUsage: jest.fn(async () => ({ count: 0, bytes: 0, quotaBytes: 0 })),
  addToGallery: jest.fn(async () => null),
  listGalleryItems: jest.fn(async () => ({ items: [], total: 0 })),
  getGalleryItem: jest.fn(async () => null),
  getGalleryRecord: mockGalleryRecord,
  updateGalleryItem: jest.fn(async () => null),
  deleteGalleryItem: jest.fn(async () => true),
  materializeForSend: jest.fn(async () => []),
  materializeForSendDetailed: jest.fn(async () => []),
  default: {},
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

  test("reflects a loopback origin and not an arbitrary one", async () => {
    const evil = await request(app)
      .get("/health/live")
      .set("Origin", "https://evil.example");
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();

    const local = await request(app)
      .get("/health/live")
      .set("Origin", "http://localhost:5173");
    expect(local.headers["access-control-allow-origin"]).toBe(
      "http://localhost:5173",
    );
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

  test("gallery media requires revalidation (no immutable) and logout clears browser cache", async () => {
    fs.mkdirSync(config.galleryDir, { recursive: true });
    const storedName = "revalidated-gallery-sample.png";
    const filePath = path.join(config.galleryDir, storedName);
    fs.writeFileSync(filePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    mockGalleryRecord.mockResolvedValue({
      storedName,
      mimeType: "image/png",
      originalName: "sample.png",
    });

    try {
      const authed = await request(app)
        .get("/api/media/gallery/gal-1/file")
        .set("Authorization", `Bearer ${validToken}`);
      expect(authed.status).toBe(200);
      expect(authed.headers["cache-control"]).toBe(
        "private, no-cache, must-revalidate",
      );
      expect(authed.headers["cache-control"]).not.toContain("immutable");
      expect(authed.headers.vary).toContain("Cookie");
      expect(authed.headers.etag).toBe(`"${storedName}"`);

      // Active session gets fast 304 revalidation
      const revalidated = await request(app)
        .get("/api/media/gallery/gal-1/file")
        .set("Authorization", `Bearer ${validToken}`)
        .set("If-None-Match", `"${storedName}"`);
      expect(revalidated.status).toBe(304);

      // Logged-out browser must not get 304/200
      const unauthed = await request(app)
        .get("/api/media/gallery/gal-1/file")
        .set("If-None-Match", `"${storedName}"`);
      expect(unauthed.status).toBe(401);

      // Logout emits Clear-Site-Data: "cache"
      const agent = request.agent(app);
      const csrfRes = await agent
        .get("/api/auth/csrf")
        .set("X-Requested-With", INTERNAL_HEADER_VALUE);
      const xsrf = (csrfRes.headers["set-cookie"] ?? [])
        .map((c) => /(?:^|;\s*)XSRF-TOKEN=([^;]+)/.exec(c)?.[1])
        .find(Boolean);
      const logoutRes = await agent
        .post("/api/auth/logout")
        .set("X-Requested-With", INTERNAL_HEADER_VALUE)
        .set("X-CSRF-Token", decodeURIComponent(xsrf));
      expect(logoutRes.status).toBe(200);
      expect(logoutRes.headers["clear-site-data"]).toBe('"cache"');
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });
});
