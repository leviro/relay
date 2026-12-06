/**
 * The realtime channel re-broadcasts every worker event to connected sockets,
 * and one of those events is `wa:qr` — the WhatsApp pairing code. A socket
 * that connects without a session receives it and can pair its own device to
 * the operator's account, so "does the handshake actually reject" is a
 * security assertion, not a nicety.
 */

import { jest } from "@jest/globals";
import jwt from "jsonwebtoken";

// The handshake now also asks whether the token's session generation is still
// the live one, which is a database read. Stubbed here so these tests keep
// asserting what they are about — signature, issuer, algorithm, cookie
// parsing — with the revocation path covered by tests/sessionVersion.test.js.
const isSessionCurrent = jest.fn(async () => true);
jest.unstable_mockModule("../src/services/sessionVersion.js", () => ({
  isSessionCurrent,
  // `services/auth.js` is in this graph too and reads the revocation half.
  revokeSessions: jest.fn(async () => 1),
  invalidateSessionVersion: jest.fn(),
  clearSessionVersionCache: jest.fn(),
  currentSessionVersion: jest.fn(async () => 0),
}));

const { config } = await import("../src/lib/config.js");
const { originGuard, requireSocketAuth } = await import(
  "../src/middleware/socketAuth.js"
);
const { generateToken } = await import("../src/services/auth.js");

/**
 * @param {{cookie?: string, auth?: object, origin?: string}} handshake
 */
function fakeSocket({ cookie, auth } = {}) {
  return {
    handshake: {
      headers: cookie ? { cookie } : {},
      auth: auth ?? {},
      address: "203.0.113.4",
    },
    data: {},
  };
}

/**
 * @param {object} socket
 * @returns {Promise<Error|undefined>} what the middleware passed to `next`
 */
function runGuard(socket) {
  return new Promise((resolve) => requireSocketAuth(socket, resolve));
}

describe("socket handshake authentication", () => {
  beforeEach(() => {
    isSessionCurrent.mockReset();
    isSessionCurrent.mockResolvedValue(true);
  });

  test("a revoked session cannot open a socket, however valid its signature", async () => {
    // `wa:qr` is broadcast to every connected socket, so a token that survived
    // a password change would still be able to pair a device.
    isSessionCurrent.mockResolvedValue(false);
    const token = generateToken({ userId: "abc", username: "admin", sv: 0 });
    const socket = fakeSocket({ cookie: `auth_token=${token}` });

    expect(await runGuard(socket)).toBeInstanceOf(Error);
    expect(socket.data.user).toBeUndefined();
  });

  test("an unreachable database refuses the connection rather than allowing it", async () => {
    isSessionCurrent.mockRejectedValue(new Error("no primary"));
    const token = generateToken({ userId: "abc", username: "admin" });
    expect(
      await runGuard(fakeSocket({ cookie: `auth_token=${token}` })),
    ).toBeInstanceOf(Error);
  });

  test("rejects a connection with no credentials at all", async () => {
    const error = await runGuard(fakeSocket());
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("Authentication required");
  });

  test("rejects a forged token", async () => {
    const forged = jwt.sign({ userId: "1" }, "not-the-real-secret", {
      issuer: "leviro-relay",
    });
    const error = await runGuard(
      fakeSocket({ cookie: `auth_token=${forged}` }),
    );
    expect(error).toBeInstanceOf(Error);
  });

  test("accepts a valid session cookie and attaches the user", async () => {
    const token = generateToken({ userId: "abc", username: "admin" });
    const socket = fakeSocket({ cookie: `auth_token=${token}` });

    const error = await runGuard(socket);

    expect(error).toBeUndefined();
    expect(socket.data.user.username).toBe("admin");
  });

  test("finds the cookie among others, in any position", async () => {
    const token = generateToken({ userId: "abc", username: "admin" });
    const socket = fakeSocket({
      cookie: `XSRF-TOKEN=xyz; auth_token=${token}; theme=night`,
    });
    expect(await runGuard(socket)).toBeUndefined();
  });

  test("is not fooled by a cookie whose name merely ends the same way", async () => {
    const token = generateToken({ userId: "abc", username: "admin" });
    const socket = fakeSocket({ cookie: `not_auth_token=${token}` });
    expect(await runGuard(socket)).toBeInstanceOf(Error);
  });

  test("accepts an explicit token for non-browser clients", async () => {
    const token = generateToken({ userId: "abc", username: "admin" });
    const socket = fakeSocket({ auth: { token } });
    expect(await runGuard(socket)).toBeUndefined();
  });

  test("rejects an expired token", async () => {
    const expired = jwt.sign({ userId: "1" }, config.jwtSecret, {
      issuer: "leviro-relay",
      algorithm: "HS256",
      expiresIn: -10,
    });
    const socket = fakeSocket({ cookie: `auth_token=${expired}` });
    expect(await runGuard(socket)).toBeInstanceOf(Error);
  });

  test("rejects a token signed by a different issuer", async () => {
    // Same secret, wrong `iss` — signing an issuer and never checking it is
    // the same as not having one.
    const wrongIssuer = jwt.sign({ userId: "1" }, config.jwtSecret, {
      issuer: "someone-else",
      algorithm: "HS256",
    });
    const socket = fakeSocket({ cookie: `auth_token=${wrongIssuer}` });
    expect(await runGuard(socket)).toBeInstanceOf(Error);
  });

  test("rejects an unsigned (alg: none) token", async () => {
    const unsigned = jwt.sign({ userId: "1" }, "", {
      algorithm: "none",
      issuer: "leviro-relay",
    });
    const socket = fakeSocket({ cookie: `auth_token=${unsigned}` });
    expect(await runGuard(socket)).toBeInstanceOf(Error);
  });
});

describe("socket origin guard", () => {
  const allow = (origins, origin) =>
    new Promise((resolve) =>
      originGuard(origins)({ headers: origin ? { origin } : {} }, (_e, ok) =>
        resolve(ok),
      ),
    );

  test("permits an allowlisted origin", async () => {
    await expect(
      allow(["https://app.example.com"], "https://app.example.com"),
    ).resolves.toBe(true);
  });

  test("rejects anything else — exact match, no suffix logic", async () => {
    await expect(
      allow(["https://app.example.com"], "https://app.example.com.evil.net"),
    ).resolves.toBe(false);
    await expect(
      allow(["https://app.example.com"], "https://evil-app.example.com"),
    ).resolves.toBe(false);
  });

  test("permits a request with no Origin — a non-browser client", async () => {
    // The same-origin policy never protected anything from these, and they
    // still have to pass the handshake auth above.
    await expect(allow(["https://app.example.com"], null)).resolves.toBe(true);
  });

  test("an empty allowlist allows loopback and private hosts only", async () => {
    await expect(allow([], "http://localhost:5173")).resolves.toBe(true);
    await expect(allow([], "http://192.168.1.20:5173")).resolves.toBe(true);
    await expect(allow([], "https://evil.example")).resolves.toBe(false);
  });
});
