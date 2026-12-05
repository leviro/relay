import { jest } from "@jest/globals";
import express from "express";
import requestHttp from "supertest";

// Isolate unit tests from any local Redis instance running during full
// coverage runs so every request uses the same deterministic in-memory store
// (preventing lazyConnect's first-request fallback split and cross-suite keys).
jest.unstable_mockModule("../src/config/redis.js", () => ({
  redisConnection: {
    status: "end",
    get: jest.fn(async () => {
      throw new Error("Redis disabled in authRateLimit unit test");
    }),
    set: jest.fn(async () => {
      throw new Error("Redis disabled in authRateLimit unit test");
    }),
    eval: jest.fn(async () => {
      throw new Error("Redis disabled in authRateLimit unit test");
    }),
    decr: jest.fn(async () => {
      throw new Error("Redis disabled in authRateLimit unit test");
    }),
    del: jest.fn(async () => {
      throw new Error("Redis disabled in authRateLimit unit test");
    }),
    multi: jest.fn(() => {
      throw new Error("Redis disabled in authRateLimit unit test");
    }),
    quit: jest.fn(async () => {}),
  },
}));

const {
  apiRateLimiter,
  loginAccountRateLimiter,
  loginAccountRateLimitKey,
  loginIpRateLimiter,
  loginIpRateLimitKey,
  loginRateLimiter,
  loginRateLimitKey,
  recordKnownLoginIp,
  strictRateLimiter,
} = await import("../src/middleware/auth.js");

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
});

function request(ip, username) {
  return { ip, body: { username }, socket: {} };
}

describe("login rate-limit keys", () => {
  test("groups IPv6 addresses from the same delegated subnet", () => {
    const first = loginRateLimitKey(request("2001:db8:abcd:1201::1", "admin"));
    const rotated = loginRateLimitKey(
      request("2001:db8:abcd:12ff::99", "admin"),
    );
    const otherSubnet = loginRateLimitKey(
      request("2001:db8:abcd:1301::1", "admin"),
    );

    expect(first).toBe(rotated);
    expect(first).not.toBe(otherSubnet);
    expect(loginIpRateLimitKey(request("2001:db8:abcd:1201::1", "a"))).toBe(
      loginIpRateLimitKey(request("2001:db8:abcd:12ff::99", "b")),
    );
  });

  test("keeps IPv4 clients and normalized usernames isolated", () => {
    expect(loginRateLimitKey(request("203.0.113.7", " Admin "))).toBe(
      loginRateLimitKey(request("203.0.113.7", "admin")),
    );
    expect(loginRateLimitKey(request("203.0.113.7", "admin"))).not.toBe(
      loginRateLimitKey(request("203.0.113.8", "admin")),
    );
    expect(loginRateLimitKey(request("203.0.113.7", "admin"))).not.toBe(
      loginRateLimitKey(request("203.0.113.7", "operator")),
    );
    expect(loginAccountRateLimitKey(request("203.0.113.7", " Admin "))).toBe(
      "admin",
    );
  });

  test("uses the socket address and a bounded fallback for malformed bodies", () => {
    const key = loginRateLimitKey({
      body: { username: { unexpected: true } },
      socket: { remoteAddress: "2001:db8:abcd:1201::1" },
    });

    expect(JSON.parse(key)).toEqual(["2001:db8:abcd:1200::/56", "unknown"]);
    expect(
      loginAccountRateLimitKey({ body: { username: { unexpected: true } } }),
    ).toBe("unknown");
  });
});

describe("independent per-IP, per-account, and combined login rate limiters", () => {
  function buildLoginApp() {
    const app = express();
    app.set("trust proxy", true);
    app.use(express.json());
    app.post(
      "/login",
      loginIpRateLimiter,
      loginRateLimiter,
      loginAccountRateLimiter,
      (_req, res) => res.status(401).json({ success: false }),
    );
    return app;
  }

  test("blocks username rotation from a single IP via loginIpRateLimiter", async () => {
    const app = buildLoginApp();
    const attackerIp = "198.51.100.10";

    for (let i = 0; i < 20; i += 1) {
      const res = await requestHttp(app)
        .post("/login")
        .set("X-Forwarded-For", attackerIp)
        .send({ username: `spray-user-${i}` });
      expect(res.status).toBe(401);
    }

    const blocked = await requestHttp(app)
      .post("/login")
      .set("X-Forwarded-For", attackerIp)
      .send({ username: "spray-user-21" });
    expect(blocked.status).toBe(429);
  });

  test("blocks distributed IP rotation against one username via loginAccountRateLimiter", async () => {
    const app = buildLoginApp();
    const targetUser = "distributed-target";

    for (let i = 1; i <= 15; i += 1) {
      const res = await requestHttp(app)
        .post("/login")
        .set("X-Forwarded-For", `198.51.101.${i}`)
        .send({ username: targetUser });
      expect(res.status).toBe(401);
    }

    const blocked = await requestHttp(app)
      .post("/login")
      .set("X-Forwarded-For", "198.51.101.99")
      .send({ username: targetUser });
    expect(blocked.status).toBe(429);
  });

  test("single attacker IP cannot burn the distributed per-account budget to DoS another IP", async () => {
    const app = buildLoginApp();
    const targetUser = "single-attacker-target";

    // Attacker sends 16 requests from one IP; loginRateLimiter stops them at #6
    // before loginAccountRateLimiter runs, so only 5 attempts count globally.
    for (let i = 0; i < 16; i += 1) {
      await requestHttp(app)
        .post("/login")
        .set("X-Forwarded-For", "198.51.104.5")
        .send({ username: targetUser });
    }

    // Legitimate operator on a different IP is NOT locked out.
    const adminRes = await requestHttp(app)
      .post("/login")
      .set("X-Forwarded-For", "198.51.104.99")
      .send({ username: targetUser });
    expect(adminRes.status).toBe(401);
  });

  test("known admin IP is not locked out by a remote distributed attack, yet remains IP+account limited", async () => {
    const app = express();
    app.set("trust proxy", true);
    app.use(express.json());
    app.post(
      "/login",
      loginIpRateLimiter,
      loginRateLimiter,
      loginAccountRateLimiter,
      (req, res) => {
        if (req.body.password === "valid") {
          return res.status(200).json({ success: true });
        }
        return res.status(401).json({ success: false });
      },
    );

    const adminIp = "198.51.105.10";
    const targetUser = "known-ip-admin";
    await recordKnownLoginIp(targetUser, { ip: adminIp, socket: {} });

    // 16 distinct unknown botnet IPs saturate loginAccountRateLimiter.
    for (let i = 1; i <= 15; i += 1) {
      const res = await requestHttp(app)
        .post("/login")
        .set("X-Forwarded-For", `198.51.106.${i}`)
        .send({ username: targetUser, password: "wrong" });
      expect(res.status).toBe(401);
    }
    const botnetBlocked = await requestHttp(app)
      .post("/login")
      .set("X-Forwarded-For", "198.51.106.99")
      .send({ username: targetUser, password: "wrong" });
    expect(botnetBlocked.status).toBe(429);

    // Known admin IP can still authenticate cleanly (no lockout DoS).
    const adminLogin = await requestHttp(app)
      .post("/login")
      .set("X-Forwarded-For", adminIp)
      .send({ username: targetUser, password: "valid" });
    expect(adminLogin.status).toBe(200);

    // Known admin IP is STILL capped at 5 total tries by loginRateLimiter
    // (1 valid login above + 4 failed tries = 5; 6th try is 429).
    for (let i = 0; i < 4; i += 1) {
      const res = await requestHttp(app)
        .post("/login")
        .set("X-Forwarded-For", adminIp)
        .send({ username: targetUser, password: "wrong" });
      expect(res.status).toBe(401);
    }
    const adminWrongBlocked = await requestHttp(app)
      .post("/login")
      .set("X-Forwarded-For", adminIp)
      .send({ username: targetUser, password: "wrong" });
    expect(adminWrongBlocked.status).toBe(429);
  });

  test("blocks repeated attempts for the same (IP, username) pair after 5 tries", async () => {
    const app = buildLoginApp();

    for (let i = 0; i < 5; i += 1) {
      const res = await requestHttp(app)
        .post("/login")
        .set("X-Forwarded-For", "198.51.102.5")
        .send({ username: "combined-target" });
      expect(res.status).toBe(401);
    }

    const blocked = await requestHttp(app)
      .post("/login")
      .set("X-Forwarded-For", "198.51.102.5")
      .send({ username: "combined-target" });
    expect(blocked.status).toBe(429);
  });

  test("does not count successful logins against the per-IP stuffing budget", async () => {
    const app = express();
    app.set("trust proxy", true);
    app.use(express.json());
    app.post(
      "/login",
      loginIpRateLimiter,
      loginAccountRateLimiter,
      loginRateLimiter,
      (_req, res) => res.status(200).json({ success: true }),
    );

    const sharedOfficeIp = "198.51.103.50";
    for (let i = 0; i < 25; i += 1) {
      const res = await requestHttp(app)
        .post("/login")
        .set("X-Forwarded-For", sharedOfficeIp)
        .send({ username: `office-user-${i}` });
      expect(res.status).toBe(200);
    }
  });
});
