import http from "node:http";
import { jest } from "@jest/globals";
import express from "express";
import request from "supertest";
import { requestThroughAgent } from "../src/lib/agentRequest.js";
import { redactSensitiveData } from "../src/lib/logger.js";
import {
  getCorrelationId,
  getRequestContext,
  resolveRequestId,
  runWithRequestContext,
  setRequestUser,
} from "../src/lib/requestContext.js";
import { createHttpLogger } from "../src/middleware/httpLogger.js";

describe("requestContext correlation propagation", () => {
  test("resolveRequestId accepts valid ids and replaces invalid/injected values", () => {
    expect(resolveRequestId("req-abc_123:456.7")).toBe("req-abc_123:456.7");
    const generated1 = resolveRequestId("bad\r\nX-Injected: 1");
    const generated2 = resolveRequestId("");
    const generated3 = resolveRequestId("x".repeat(200));
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    expect(generated1).toMatch(uuidPattern);
    expect(generated2).toMatch(uuidPattern);
    expect(generated3).toMatch(uuidPattern);
  });

  test("isolates correlation ids and actors across concurrent async scopes", async () => {
    const [a, b] = await Promise.all([
      runWithRequestContext({ requestId: "req-A" }, async () => {
        setRequestUser({ userId: "user-1" });
        await new Promise((r) => setTimeout(r, 10));
        return getRequestContext();
      }),
      runWithRequestContext(
        { requestId: "req-B", jobId: "job-9" },
        async () => {
          setRequestUser({ apiKeyId: "key-2" });
          await new Promise((r) => setTimeout(r, 5));
          return getRequestContext();
        },
      ),
    ]);

    expect(a).toEqual({ requestId: "req-A", userId: "user-1" });
    expect(b).toEqual({
      requestId: "req-B",
      jobId: "job-9",
      apiKeyId: "key-2",
    });
    expect(getCorrelationId()).toBeNull();
  });
});

describe("structured Pino HTTP logging middleware", () => {
  test("echoes valid X-Request-Id, strips query strings from path, and logs structured fields", async () => {
    const fakeLog = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const app = express();
    app.use(
      createHttpLogger({
        logger: fakeLog,
        skip: (req) => req.path.startsWith("/health"),
      }),
    );
    app.get("/health/live", (_req, res) => res.json({ ok: true }));
    app.get("/api/ping", (req, res) =>
      res.json({ reqId: req.id, ctxId: getCorrelationId() }),
    );
    app.get("/api/warn", (_req, res) => res.status(400).json({ ok: false }));
    app.get("/api/fail", (_req, res) => res.status(500).json({ ok: false }));

    const okRes = await request(app)
      .get("/api/ping?token=supersecret")
      .set("X-Request-Id", "client-trace-42");

    expect(okRes.status).toBe(200);
    expect(okRes.headers["x-request-id"]).toBe("client-trace-42");
    expect(okRes.body).toEqual({
      reqId: "client-trace-42",
      ctxId: "client-trace-42",
    });
    expect(fakeLog.info).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: "client-trace-42",
        method: "GET",
        path: "/api/ping",
        statusCode: 200,
        durationMs: expect.any(Number),
      }),
      "HTTP request completed",
    );

    // Health checks still receive X-Request-Id but skip log spam
    fakeLog.info.mockClear();
    const healthRes = await request(app).get("/health/live");
    expect(healthRes.headers["x-request-id"]).toBeTruthy();
    expect(fakeLog.info).not.toHaveBeenCalled();

    // 4xx -> warn, 5xx -> error
    await request(app).get("/api/warn");
    expect(fakeLog.warn).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 400 }),
      "HTTP request rejected",
    );
    await request(app).get("/api/fail");
    expect(fakeLog.error).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 500 }),
      "HTTP request failed",
    );
  });
});

describe("logger redactSensitiveData circular reference safety", () => {
  test("handles circular objects and arrays without throwing while redacting sensitive keys", () => {
    const obj = {
      name: "operator",
      password: "super-secret-password",
      authorization: "Bearer topsecretvalue1234567890",
      cookie: "auth_token=abc",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    };
    obj.self = obj;
    const arr = ["hello"];
    arr.push(arr);
    obj.list = arr;

    const redacted = redactSensitiveData(obj);
    expect(redacted.self).toBe("[Circular]");
    expect(redacted.list[1]).toBe("[Circular]");
    expect(redacted.createdAt).toBeInstanceOf(Date);
    expect(redacted.password).toMatch(/^\[REDACTED:[a-f0-9]{12}\]$/);
    expect(redacted.authorization).toMatch(/^\[REDACTED:[a-f0-9]{12}\]$/);
    expect(redacted.cookie).toMatch(/^\[REDACTED:[a-f0-9]{12}\]$/);
    expect(redacted.name).toBe("operator");
  });
});

describe("outbound HTTP correlation propagation", () => {
  let server;
  let baseUrl;
  let lastRequestId;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      lastRequestId = req.headers["x-request-id"] ?? null;
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("ok");
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  test("attaches X-Request-Id from AsyncLocalStorage and preserves explicit caller headers", async () => {
    await runWithRequestContext({ requestId: "corr-999" }, async () => {
      await requestThroughAgent(`${baseUrl}/auto`);
      expect(lastRequestId).toBe("corr-999");

      await requestThroughAgent(`${baseUrl}/explicit`, {
        headers: { "x-request-id": "custom-123" },
      });
      expect(lastRequestId).toBe("custom-123");
    });

    await requestThroughAgent(`${baseUrl}/none`);
    expect(lastRequestId).toBeNull();
  });
});
