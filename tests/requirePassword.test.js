import { jest } from "@jest/globals";

/**
 * Confirming the admin password before minting a credential.
 *
 * The point of the guard is that it can be satisfied twice over — by the
 * password in the body (the first time) or by the grant that check left behind
 * (every time after) — while never being satisfied by the *client's* claim to
 * have confirmed already. The session hint in `sessionStorage` is a UI nicety;
 * forging it has to change nothing here.
 */

const findById = jest.fn();
const verifyPassword = jest.fn();
const countPasswordAttempt = jest.fn(async () => ({
  allowed: true,
  retryAfterSeconds: 0,
}));
const clearPasswordAttempts = jest.fn(async () => {});

jest.unstable_mockModule("../src/models/AdminUser.js", () => ({
  AdminUser: { findById },
}));
// The real one opens a Redis connection; the budget's own arithmetic is
// covered in tests/passwordAttempts.test.js.
jest.unstable_mockModule("../src/lib/passwordAttempts.js", () => ({
  countPasswordAttempt,
  clearPasswordAttempts,
}));
jest.unstable_mockModule("../src/services/auth.js", () => ({
  verifyPassword,
  authenticateAdmin: jest.fn(),
  changePassword: jest.fn(),
  changeUsername: jest.fn(),
}));

const { requirePassword } = await import(
  "../src/middleware/requirePassword.js"
);
const { grantSudo, hasSudo, SUDO_COOKIE_NAME } = await import(
  "../src/lib/sudoGrant.js"
);

/** A response double that records the cookie the grant sets. */
function makeRes() {
  const res = {
    statusCode: null,
    body: null,
    cookies: {},
    headers: {},
    cookie(name, value) {
      res.cookies[name] = value;
    },
    set(name, value) {
      res.headers[name] = value;
      return res;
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
  verifyPassword.mockReset();
  countPasswordAttempt.mockReset();
  clearPasswordAttempts.mockReset();
  findById.mockReturnValue({ lean: async () => ({ passwordHash: "hash" }) });
  countPasswordAttempt.mockResolvedValue({
    allowed: true,
    retryAfterSeconds: 0,
  });
});

describe("satisfying the guard", () => {
  test("the right password lets the request through and leaves a grant", async () => {
    verifyPassword.mockResolvedValue(true);
    const req = { user: { userId: "u1" }, body: { password: "correct" } };
    const res = makeRes();
    const next = jest.fn();

    await requirePassword(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.cookies[SUDO_COOKIE_NAME]).toBeTruthy();
  });

  test("the password is stripped before any controller sees it", async () => {
    verifyPassword.mockResolvedValue(true);
    const req = {
      user: { userId: "u1" },
      body: { password: "correct", name: "k" },
    };
    await requirePassword(req, makeRes(), jest.fn());
    expect(req.body.password).toBeUndefined();
    expect(req.body.name).toBe("k");
  });

  test("a live grant means the body never has to carry the password again", async () => {
    const granting = makeRes();
    grantSudo(granting, "u1");
    const req = {
      user: { userId: "u1" },
      cookies: { [SUDO_COOKIE_NAME]: granting.cookies[SUDO_COOKIE_NAME] },
      body: {},
    };
    const next = jest.fn();

    await requirePassword(req, makeRes(), next);

    expect(next).toHaveBeenCalledTimes(1);
    // Not a single database read: that is the whole point of remembering.
    expect(findById).not.toHaveBeenCalled();
  });
});

describe("refusing the guard", () => {
  test("no password and no grant asks for one, distinguishably", async () => {
    const res = makeRes();
    await requirePassword({ user: { userId: "u1" }, body: {} }, res, jest.fn());
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe("PASSWORD_REQUIRED");
  });

  test("a wrong password says so, and grants nothing", async () => {
    verifyPassword.mockResolvedValue(false);
    const res = makeRes();
    const next = jest.fn();

    await requirePassword(
      { user: { userId: "u1" }, body: { password: "nope" } },
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    // A separate code from PASSWORD_REQUIRED: one re-opens the prompt, the
    // other shows an error inside it.
    expect(res.body.error).toBe("PASSWORD_INVALID");
    expect(res.cookies[SUDO_COOKIE_NAME]).toBeUndefined();
  });

  test("a grant issued to another user does not carry over", async () => {
    // Logging in as someone else must not inherit their confirmation.
    const granting = makeRes();
    grantSudo(granting, "u1");
    const req = {
      user: { userId: "u2" },
      cookies: { [SUDO_COOKIE_NAME]: granting.cookies[SUDO_COOKIE_NAME] },
      body: {},
    };
    expect(hasSudo(req)).toBe(false);

    const res = makeRes();
    await requirePassword(req, res, jest.fn());
    expect(res.body.error).toBe("PASSWORD_REQUIRED");
  });

  test("guessing is capped, and the hash never runs once it is", async () => {
    countPasswordAttempt.mockResolvedValue({
      allowed: false,
      retryAfterSeconds: 42,
    });
    const res = makeRes();
    const next = jest.fn();

    await requirePassword(
      { user: { userId: "u1" }, body: { password: "guess" } },
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(429);
    expect(res.body.error).toBe("PASSWORD_RATE_LIMITED");
    expect(res.headers["Retry-After"]).toBe("42");
    // The point is the CPU as much as the guess: Argon2id at 64 MB is not run
    // for an attempt that was already over budget.
    expect(verifyPassword).not.toHaveBeenCalled();
  });

  test("a correct password clears the budget it spent", async () => {
    verifyPassword.mockResolvedValue(true);
    await requirePassword(
      { user: { userId: "u1" }, body: { password: "correct" } },
      makeRes(),
      jest.fn(),
    );
    expect(clearPasswordAttempts).toHaveBeenCalledTimes(1);
  });

  test("a wrong password does not clear it", async () => {
    verifyPassword.mockResolvedValue(false);
    await requirePassword(
      { user: { userId: "u1" }, body: { password: "nope" } },
      makeRes(),
      jest.fn(),
    );
    expect(clearPasswordAttempts).not.toHaveBeenCalled();
  });

  test("a forged cookie is not a grant", async () => {
    const req = {
      user: { userId: "u1" },
      cookies: { [SUDO_COOKIE_NAME]: "not.a.jwt" },
      body: {},
    };
    expect(hasSudo(req)).toBe(false);
  });
});
