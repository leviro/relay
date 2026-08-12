import { jest } from "@jest/globals";

/**
 * The budget for guessing the admin password.
 *
 * Both places that verify a password outside login — `/auth/confirm-password`
 * and the `requirePassword` guard — used to run Argon2id for every attempt a
 * session token cared to make, with no ceiling. So what matters here is the
 * arithmetic: that address rotation cannot buy a bigger budget, and that
 * getting it right hands the budget back.
 */

/** A counter double with the Store shape, so no Redis is involved. */
const hits = new Map();
const store = {
  init: jest.fn(),
  increment: jest.fn(async (key) => {
    const total = (hits.get(key) ?? 0) + 1;
    hits.set(key, total);
    return { totalHits: total, resetTime: new Date(Date.now() + 900_000) };
  }),
  resetKey: jest.fn(async (key) => {
    hits.delete(key);
  }),
};

jest.unstable_mockModule("../src/middleware/rateLimitStore.js", () => ({
  createRateLimitStore: () => store,
  countHit: jest.fn(),
}));

const { countPasswordAttempt, clearPasswordAttempts } = await import(
  "../src/lib/passwordAttempts.js"
);

const request = (userId, ip) => ({ user: { userId }, ip, socket: {} });

beforeEach(() => {
  hits.clear();
  store.increment.mockClear();
  store.resetKey.mockClear();
});

/** Attempt `n` times from one request identity, returning the last verdict. */
async function attempts(req, n) {
  let last;
  for (let i = 0; i < n; i++) last = await countPasswordAttempt(req);
  return last;
}

test("a handful of tries is fine — an operator mistypes", async () => {
  const verdict = await attempts(request("u1", "203.0.113.7"), 5);
  expect(verdict.allowed).toBe(true);
});

test("one client runs out well before the account does", async () => {
  const verdict = await attempts(request("u1", "203.0.113.7"), 9);
  expect(verdict.allowed).toBe(false);
  expect(verdict.retryAfterSeconds).toBeGreaterThan(0);
});

test("rotating the address does not buy a fresh budget", async () => {
  // Eight from each of three addresses stays inside every per-client budget
  // and still crosses the account-wide one, which is the point of counting
  // both.
  for (const ip of ["203.0.113.1", "203.0.113.2", "203.0.113.3"]) {
    await attempts(request("u1", ip), 8);
  }
  const verdict = await countPasswordAttempt(request("u1", "203.0.113.4"));
  expect(verdict.allowed).toBe(false);
});

test("IPv6 addresses in one delegated subnet count as one client", async () => {
  await attempts(request("u1", "2001:db8:abcd:1201::1"), 4);
  const verdict = await attempts(request("u1", "2001:db8:abcd:12ff::99"), 5);
  expect(verdict.allowed).toBe(false);
});

test("another account is unaffected", async () => {
  await attempts(request("u1", "203.0.113.7"), 12);
  await expect(
    countPasswordAttempt(request("u2", "203.0.113.7")),
  ).resolves.toMatchObject({ allowed: true });
});

test("getting it right gives the budget back", async () => {
  const req = request("u1", "203.0.113.7");
  await attempts(req, 7);
  await clearPasswordAttempts(req);
  await expect(attempts(req, 7)).resolves.toMatchObject({ allowed: true });
});
