import { AdminUser } from "../../src/models/AdminUser.js";
import { clearCollections } from "./harness.js";
import {
  AUTH_COOKIE,
  browser,
  createAdmin,
  INTERNAL_HEADER,
  login,
  sessionCookie,
  startHttpApp,
} from "./httpHarness.js";

/**
 * The authentication surface, end to end.
 *
 * Every one of these runs the real middleware stack in the real order — CSRF,
 * `internalOnly`, `requireAuth`, the audit log — against a real MongoDB. The
 * unit tests cover each middleware in isolation and cannot answer the question
 * this file exists for: whether an unauthenticated request is actually turned
 * away by the arrangement that is deployed.
 */

let http;
/** @type {import("supertest").Agent} */
let agent;

beforeAll(async () => {
  http = await startHttpApp();
});

afterAll(async () => {
  await http?.stop();
});

beforeEach(async () => {
  await clearCollections();
  agent = http.newAgent();
});

describe("signing in", () => {
  test("the right password sets an httpOnly session cookie", async () => {
    const admin = await createAdmin();
    const send = await browser(agent);

    const res = await send("post", "/api/auth/login").send({
      username: admin.username,
      password: admin.password,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.username).toBe(admin.username);

    const cookie = sessionCookie(res);
    expect(cookie).toBeTruthy();
    // Not readable from JavaScript: an XSS on the dashboard must not be able
    // to walk off with the session.
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
  });

  test("the response never carries the password hash", async () => {
    const admin = await createAdmin();
    const send = await browser(agent);
    const res = await send("post", "/api/auth/login").send({
      username: admin.username,
      password: admin.password,
    });

    const body = JSON.stringify(res.body);
    expect(body).not.toMatch(/passwordHash/);
    // An argon2 hash, by its prefix. The DTO layer is what keeps it out, and
    // this is the assertion that notices if a mapper starts spreading the
    // document instead.
    expect(body).not.toMatch(/\$argon2/);
  });

  test("a wrong password is refused, and says the same thing as a wrong name", async () => {
    // Distinguishable answers turn the login form into a username oracle.
    const admin = await createAdmin();
    const send = await browser(agent);

    const wrongPassword = await send("post", "/api/auth/login").send({
      username: admin.username,
      password: "not-the-password",
    });
    const wrongUser = await send("post", "/api/auth/login").send({
      username: "nobody-at-all",
      password: admin.password,
    });

    expect(wrongPassword.status).toBe(401);
    expect(wrongUser.status).toBe(401);
    expect(wrongPassword.body.error).toBe(wrongUser.body.error);
    expect(sessionCookie(wrongPassword)).toBeUndefined();
  });

  test("a login without a CSRF token is refused", async () => {
    const admin = await createAdmin();

    const res = await agent
      .post("/api/auth/login")
      .set(...INTERNAL_HEADER)
      .send({ username: admin.username, password: admin.password });

    expect(res.status).toBe(403);
    expect(sessionCookie(res)).toBeUndefined();
  });

  test("a request without the SPA's own header is answered 404, not 403", async () => {
    // `internalOnly` does not confirm that the internal surface exists. 403
    // would say "this endpoint is real and you may not have it", which is the
    // half of the answer worth withholding from an address bar or a scanner.
    const admin = await createAdmin();
    await login(agent, admin);

    const res = await agent.get("/api/auth/me");
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Endpoint not found");
  });
});

describe("who am I", () => {
  test("an anonymous caller is 401, not a redirect and not a 500", async () => {
    const res = await agent.get("/api/auth/me").set(...INTERNAL_HEADER);
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  test("a signed-in caller gets their own row and nothing else", async () => {
    const admin = await createAdmin();
    await login(agent, admin);

    const res = await agent.get("/api/auth/me").set(...INTERNAL_HEADER);
    expect(res.status).toBe(200);
    expect(res.body.data.user.username).toBe(admin.username);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$argon2/);
  });

  test("a forged token is refused", async () => {
    await createAdmin();
    // A fresh agent, so the jar is genuinely empty and this is the only cookie
    // in play.
    const res = await http
      .newAgent()
      .get("/api/auth/me")
      .set(...INTERNAL_HEADER)
      .set("Cookie", `${AUTH_COOKIE}=not.a.jwt`);
    expect(res.status).toBe(401);
  });

  test("a token signed with the wrong secret is refused", async () => {
    const admin = await createAdmin();
    const jwt = (await import("jsonwebtoken")).default;
    const forged = jwt.sign(
      { userId: String(admin.user._id), username: admin.username, sv: 0 },
      "a-completely-different-signing-secret",
      { expiresIn: "24h" },
    );

    const res = await http
      .newAgent()
      .get("/api/auth/me")
      .set(...INTERNAL_HEADER)
      .set("Cookie", `${AUTH_COOKIE}=${forged}`);
    expect(res.status).toBe(401);
  });

  test("an expired token is refused", async () => {
    const admin = await createAdmin();
    const jwt = (await import("jsonwebtoken")).default;
    const { config } = await import("../../src/lib/config.js");
    const expired = jwt.sign(
      { userId: String(admin.user._id), username: admin.username, sv: 0 },
      config.jwtSecret,
      { expiresIn: "-1s" },
    );

    const res = await http
      .newAgent()
      .get("/api/auth/me")
      .set(...INTERNAL_HEADER)
      .set("Cookie", `${AUTH_COOKIE}=${expired}`);
    expect(res.status).toBe(401);
  });
});

describe("signing out", () => {
  test("logout clears the cookie with the attributes it was set with", async () => {
    // A `clearCookie` that omits them leaves the cookie in place on HTTPS, so
    // "log out" logs nobody out — and the failure is invisible in development,
    // where the cookie is not `Secure` in the first place.
    const admin = await createAdmin();
    await login(agent, admin);
    const send = await browser(agent);

    const res = await send("post", "/api/auth/logout");
    expect(res.status).toBe(200);

    const cleared = sessionCookie(res);
    expect(cleared).toMatch(new RegExp(`^${AUTH_COOKIE}=;`));
    expect(cleared).toMatch(/HttpOnly/i);
    expect(cleared).toMatch(/SameSite=Strict/i);
  });

  test("logout-all revokes a token that is still in someone else's hands", async () => {
    // The point of the session-version counter: an ordinary logout only clears
    // the cookie in *this* browser, and a copied token keeps working for the
    // rest of its 24 hours.
    const admin = await createAdmin();
    const loggedIn = await login(agent, admin);
    const stolen = /auth_token=([^;]+)/.exec(sessionCookie(loggedIn))?.[1];
    expect(stolen).toBeTruthy();

    // The stolen copy works, right up until it does not.
    const thief = http.newAgent();
    const before = await thief
      .get("/api/auth/me")
      .set(...INTERNAL_HEADER)
      .set("Cookie", `${AUTH_COOKIE}=${stolen}`);
    expect(before.status).toBe(200);

    const send = await browser(agent);
    await send("post", "/api/auth/logout-all").expect(200);

    const after = await http
      .newAgent()
      .get("/api/auth/me")
      .set(...INTERNAL_HEADER)
      .set("Cookie", `${AUTH_COOKIE}=${stolen}`);
    expect(after.status).toBe(401);
  });
});

describe("changing the password", () => {
  test("the old token stops working, on every device", async () => {
    const admin = await createAdmin();
    const loggedIn = await login(agent, admin);
    const copy = /auth_token=([^;]+)/.exec(sessionCookie(loggedIn))?.[1];
    const send = await browser(agent);

    const changed = await send("post", "/api/auth/change-password").send({
      currentPassword: admin.password,
      newPassword: "an-entirely-different-passphrase",
    });
    expect(changed.status).toBe(200);

    const elsewhere = await http
      .newAgent()
      .get("/api/auth/me")
      .set(...INTERNAL_HEADER)
      .set("Cookie", `${AUTH_COOKIE}=${copy}`);
    expect(elsewhere.status).toBe(401);
  });

  test("the new password is what works afterwards", async () => {
    const admin = await createAdmin();
    await login(agent, admin);
    const send = await browser(agent);
    await send("post", "/api/auth/change-password")
      .send({
        currentPassword: admin.password,
        newPassword: "an-entirely-different-passphrase",
      })
      .expect(200);

    const fresh = http.newAgent();
    await expect(
      login(fresh, {
        username: admin.username,
        password: "an-entirely-different-passphrase",
      }),
    ).resolves.toBeTruthy();
  });

  test("the wrong current password changes nothing", async () => {
    const admin = await createAdmin();
    await login(agent, admin);
    const send = await browser(agent);

    const res = await send("post", "/api/auth/change-password").send({
      currentPassword: "not-it",
      newPassword: "an-entirely-different-passphrase",
    });
    expect(res.status).toBe(400);

    const row = await AdminUser.findById(admin.user._id).select(
      "+passwordHash",
    );
    expect(row.passwordHash).toBe(admin.user.passwordHash);
  });
});

describe("brute force", () => {
  test("repeated wrong passwords are eventually throttled", async () => {
    const admin = await createAdmin();
    const send = await browser(agent);

    const statuses = [];
    for (let i = 0; i < 12; i++) {
      const res = await send("post", "/api/auth/login").send({
        username: admin.username,
        password: `wrong-${i}`,
      });
      statuses.push(res.status);
      if (res.status === 429) break;
    }

    expect(statuses).toContain(429);
    // Every attempt before the wall was refused on its own merits, not
    // accidentally accepted while the counter was still low.
    expect(statuses.filter((s) => s === 200)).toHaveLength(0);
  });

  test("the wall is per account, so one account cannot lock out another", async () => {
    // Keyed on `(ip, username)`. Keyed on the IP alone, anybody could lock an
    // operator out of their own dashboard by guessing badly on purpose from
    // the same NAT.
    const victim = await createAdmin();
    const attacker = await createAdmin();
    const send = await browser(agent);

    for (let i = 0; i < 8; i++) {
      await send("post", "/api/auth/login").send({
        username: attacker.username,
        password: `wrong-${i}`,
      });
    }

    const res = await send("post", "/api/auth/login").send({
      username: victim.username,
      password: victim.password,
    });
    expect(res.status).toBe(200);
  });
});
