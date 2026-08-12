import { jest } from "@jest/globals";

/**
 * Revoking a JWT.
 *
 * A signature stays valid for the full 24 hours whatever the operator does, so
 * "log out" and "change your password" reached only the browser that asked —
 * a copy of the token taken beforehand kept working from anywhere else. These
 * tests are about the counter that closes that: every token names the session
 * generation it was minted under, and bumping the stored one orphans all of
 * them at once.
 */

const findById = jest.fn();
const findByIdAndUpdate = jest.fn();

jest.unstable_mockModule("../src/models/AdminUser.js", () => ({
  AdminUser: { findById, findByIdAndUpdate },
}));

const {
  clearSessionVersionCache,
  currentSessionVersion,
  isSessionCurrent,
  revokeSessions,
} = await import("../src/services/sessionVersion.js");
const { requireAuth } = await import("../src/middleware/auth.js");
const { generateToken } = await import("../src/services/auth.js");
const { grantSudo, hasSudo, SUDO_COOKIE_NAME } = await import(
  "../src/lib/sudoGrant.js"
);

/** `AdminUser.findById(...).lean()` resolving to one stored version. */
function storedVersion(version) {
  findById.mockReturnValue({
    lean: async () => (version === null ? null : { sessionVersion: version }),
  });
}

function makeRes() {
  const res = {
    statusCode: null,
    body: null,
    cookies: {},
    cleared: [],
    cookie(name, value) {
      res.cookies[name] = value;
    },
    clearCookie(name) {
      res.cleared.push(name);
    },
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

beforeEach(() => {
  findById.mockReset();
  findByIdAndUpdate.mockReset();
  clearSessionVersionCache();
  storedVersion(0);
});

describe("which tokens are still live", () => {
  test("a token minted under the current version passes", async () => {
    storedVersion(3);
    await expect(isSessionCurrent({ userId: "u1", sv: 3 })).resolves.toBe(true);
  });

  test("a token from before the bump does not", async () => {
    storedVersion(3);
    await expect(isSessionCurrent({ userId: "u1", sv: 2 })).resolves.toBe(
      false,
    );
  });

  test("a token issued before the field existed reads as version 0", async () => {
    // Upgrading to this code must not sign the operator out on deploy; the
    // first revocation is what ends the old token.
    storedVersion(0);
    await expect(isSessionCurrent({ userId: "u1" })).resolves.toBe(true);
    storedVersion(1);
    clearSessionVersionCache();
    await expect(isSessionCurrent({ userId: "u1" })).resolves.toBe(false);
  });

  test("a token for an account that no longer exists is dead", async () => {
    storedVersion(null);
    await expect(isSessionCurrent({ userId: "gone", sv: 0 })).resolves.toBe(
      false,
    );
  });

  test("a payload with no user is dead without asking the database", async () => {
    await expect(isSessionCurrent(null)).resolves.toBe(false);
    expect(findById).not.toHaveBeenCalled();
  });

  test("repeated checks reuse one read", async () => {
    storedVersion(0);
    await currentSessionVersion("u1");
    await currentSessionVersion("u1");
    await currentSessionVersion("u1");
    expect(findById).toHaveBeenCalledTimes(1);
  });

  test("a revocation is visible immediately in the process that made it", async () => {
    storedVersion(0);
    await currentSessionVersion("u1");

    findByIdAndUpdate.mockReturnValue({
      lean: async () => ({ sessionVersion: 1 }),
    });
    storedVersion(1);
    await expect(revokeSessions("u1")).resolves.toBe(1);

    // Not the cached 0: the bump dropped the entry rather than waiting out
    // the TTL.
    await expect(currentSessionVersion("u1")).resolves.toBe(1);
  });
});

describe("requireAuth enforces it", () => {
  const token = () => generateToken({ userId: "u1", username: "admin", sv: 0 });

  test("a current session goes through", async () => {
    storedVersion(0);
    const req = { cookies: { auth_token: token() }, headers: {} };
    const next = jest.fn();

    await requireAuth(req, makeRes(), next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user.username).toBe("admin");
  });

  test("a stolen token stops working the moment the version moves", async () => {
    const stolen = token();
    storedVersion(1);
    const res = makeRes();
    const next = jest.fn();

    await requireAuth(
      { cookies: { auth_token: stolen }, headers: {} },
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(res.cleared).toContain("auth_token");
  });

  test("an unreachable database is a 503, not a false 'signed out'", async () => {
    findById.mockReturnValue({
      lean: async () => {
        throw new Error("no primary available");
      },
    });
    const res = makeRes();
    const next = jest.fn();

    await requireAuth(
      { cookies: { auth_token: token() }, headers: {} },
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    // The cookie survives: the session was never established to be over.
    expect(res.cleared).not.toContain("auth_token");
  });
});

describe("the password confirmation dies with the session", () => {
  test("a grant does not survive a revocation", async () => {
    const granting = makeRes();
    grantSudo(granting, "u1", 0);
    const cookie = granting.cookies[SUDO_COOKIE_NAME];

    // Same user, same cookie — but the token they are now holding was issued
    // after the bump, so the confirmation that came before it is not theirs.
    expect(
      hasSudo({
        user: { userId: "u1", sv: 0 },
        cookies: { [SUDO_COOKIE_NAME]: cookie },
      }),
    ).toBe(true);
    expect(
      hasSudo({
        user: { userId: "u1", sv: 1 },
        cookies: { [SUDO_COOKIE_NAME]: cookie },
      }),
    ).toBe(false);
  });
});
