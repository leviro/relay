# Testing

The philosophy is in `code-quality.md`. This file is the toolchain and the patterns for the things that are actually hard to test: databases, queues, webhooks, race conditions, and time.

## Contents
- [Choosing the runner](#choosing-the-runner)
- [What to test, in priority order](#what-to-test-in-priority-order)
- [API tests with Supertest](#api-tests-with-supertest)
- [Database](#database)
- [Mocking outbound HTTP](#mocking-outbound-http)
- [Time, randomness, ids](#time-randomness-ids)
- [Queues and cron](#queues-and-cron)
- [Webhook contract tests](#webhook-contract-tests)
- [Race conditions and idempotency](#race-conditions-and-idempotency)
- [Frontend](#frontend)
- [E2E with Playwright](#e2e-with-playwright)
- [Accessibility tests](#accessibility-tests)
- [CI](#ci)

---

## Choosing the runner

**[CONTEXTUAL]** Match the project; don't introduce a second one.

- **`node:test`** — built in, zero dependencies, good enough for a backend service. `node --test --experimental-test-coverage`. The right default for a small Node/Express project that doesn't already have a runner.
- **Vitest** — the default for anything using Vite, Next.js, or heavy TypeScript/ESM. Fast, Jest-compatible API, good watch mode. Prefer it over Jest for new frontend work.
- **Jest** — only if the project is already on it. ESM support is still awkward.

**[AVOID]** Adding Jest to a project that has Vitest, or a second assertion library. One runner, one assertion style.

## What to test, in priority order

Generated test suites tend to be 40 shallow unit tests of pure functions and zero coverage of the paths that break. Invert that:

1. **Money and auth paths.** Anything that charges, refunds, grants access, or changes a role. Test the failure branches, not just success.
2. **Authorization**, explicitly: user A cannot read/modify user B's resource. One test per protected endpoint. This is the bug class that costs the most and the one nobody writes tests for.
3. **Integration through the HTTP layer** — request in, database state out. For CRUD-shaped code this catches far more real bugs than unit tests of the service layer.
4. **Idempotency and retries** — the same webhook twice, the same job twice.
5. **Validation boundaries** — empty, null, wrong type, oversized, injection payloads.
6. **Pure logic with real branching** — pricing rules, date math, state machines. Genuinely worth unit tests.
7. **Happy-path unit tests of thin wrappers.** Lowest value; write them last or not at all.

## API tests with Supertest

**[SHOULD]** Export the `app` separately from the `listen()` call, so tests can drive it without binding a port:

```js
// app.js — exports the express app
// server.js — imports app, calls app.listen()

import request from 'supertest';
import { app } from '../src/app.js';

test('rejects another user\'s invoice', async () => {
  const res = await request(app)
    .get(`/invoices/${otherUsersInvoiceId}`)
    .set('Authorization', `Bearer ${tokenForUserA}`);
  expect(res.status).toBe(404);        // not 403 — don't confirm existence
});
```

For NestJS, `Test.createTestingModule` + `app.getHttpServer()` gives the same thing with the real DI graph — override only the outermost dependencies (payment gateway, mailer), not internal services.

**[SHOULD]** Assert on status **and** the response shape. A test that only checks `200` passes when the endpoint returns `{}`.

## Database

**[SHOULD] Testcontainers is the honest option.** It starts a real MongoDB/Postgres/Redis in Docker for the test run, so you test against the actual engine — real index behavior, real unique constraints, real transactions.

```js
const container = await new MongoDBContainer('mongo:8').start();
process.env.MONGO_URI = container.getConnectionString();
```

Slower to start (seconds), so start it once per suite in a global setup, not per file.

**[CONTEXTUAL] `mongodb-memory-server`** is faster and needs no Docker, which makes it attractive — but be aware of what it costs you: it downloads a real mongod binary on first run (flaky in CI without caching), and a standalone instance **does not support transactions** unless you configure it as a replica set. If the code under test uses sessions, this silently doesn't exercise them. Fine for schema/query tests, wrong for transaction tests.

**[AVOID]** Mocking Mongoose/TypeORM. A mocked model verifies that you called the mock, not that the query is correct — and query correctness is the thing that breaks. `jest.mock('../models/User')` tests almost nothing of value.

**[MUST]** Isolation between tests: truncate collections/tables in `beforeEach`, or wrap each test in a transaction that rolls back. Tests that depend on data left by a previous test pass locally and fail in CI when the order changes.

**[SHOULD]** Seed via factories, not fixture files. A factory with overrides (`makeUser({ role: 'admin' })`) keeps tests readable and survives schema changes; a 300-line JSON fixture does not.

## Mocking outbound HTTP

**[SHOULD] MSW (Mock Service Worker)** — intercepts at the network layer, so the same handlers work in Node tests, browser tests, and Storybook, and your code under test uses its real HTTP client.

```js
server.use(
  http.post('https://api.provider.com/charge', () =>
    HttpResponse.json({ id: 'ch_1', status: 'succeeded' })),
);
```

**[MUST]** Test the *failure* responses too — 500, 429, timeout, malformed body. That's where the bugs are, and it's the half nobody writes. A test suite that only mocks success proves nothing about resilience.

**[MUST]** No real network in unit or integration tests. Fail the suite if an unmocked request escapes (`onUnhandledRequest: 'error'`). A test that quietly hits a live API is flaky, slow, and occasionally expensive.

Nock is the older alternative and fine if already in use.

## Time, randomness, ids

**[MUST]** Anything time-dependent needs a fake clock, or the test fails at midnight, at month boundaries, or in a different timezone.

- `vi.useFakeTimers()` / `mock.timers` in `node:test`, with `setSystemTime`.
- **[SHOULD]** Better: inject a clock (`now: () => Date`) into services rather than calling `Date.now()` inside them. Then no mocking is needed and the dependency is visible.
- Fake timers also let you test debounce, backoff, and TTL logic without actually waiting.
- Seed or inject randomness and id generation, so assertions can be exact.
- **[SHOULD]** Set `TZ=UTC` in the test environment, and add at least one test in a non-UTC timezone for date-boundary logic. "Bookings on the 1st" behaves differently in Cairo than in UTC.

## Queues and cron

- **[SHOULD]** Test the **handler as a plain function** with a fake job object — that's where the logic is, and it needs no Redis.
- **[CONTEXTUAL]** Test the wiring separately with a real Redis (Testcontainers) for the things that only exist at that layer: dedup by `jobId`, retry counts, `UnrecoverableError` going straight to failed.
- **[MUST]** Test that the handler is idempotent by invoking it twice with the same payload and asserting the side effect happened once. This is the highest-value queue test and it's rarely written.
- For cron: test the function the schedule calls, not the schedule itself. Separately assert that the scheduler config contains what you expect (one entry per job, right expression, right timezone) — that catches the duplicate-schedule bug.

## Webhook contract tests

**[SHOULD]** For every provider you receive webhooks from (Stripe, Paymob, Channex):

- **Signature verification is tested against a real captured payload**, including the negative case: a tampered body must be rejected. A signature check that always passes is worse than none.
- **Raw-body handling**: the test must send the exact bytes, because the signature covers them. This is precisely the thing that breaks when someone adds a global JSON parser.
- **Replay**: the same event id twice produces one effect.
- **Out-of-order delivery**: `payment.succeeded` arriving before `payment.created`. Providers do not guarantee order.
- **Unknown event types** don't crash the handler.
- Keep a folder of real captured payloads (redacted) as fixtures. Hand-written approximations of a provider's payload shape are always subtly wrong.

## Race conditions and idempotency

**[SHOULD]** These are testable and almost never tested. Fire concurrent requests and assert the invariant:

```js
test('only one booking wins the last room', async () => {
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => bookRoom(roomId, userIds.pop())),
  );
  const ok = results.filter(r => r.value?.success);
  expect(ok).toHaveLength(1);
  expect((await Room.findById(roomId)).availableCount).toBe(0);
});
```

The same shape tests double-submit protection, idempotency keys, and inventory decrements. It requires a real database — this is a case where mocks would hide the entire bug.

## Frontend

- **React Testing Library**, not Enzyme (unmaintained, and its API encourages testing implementation).
- **[MUST]** Query by role and accessible name (`getByRole('button', { name: /save/i })`) rather than test ids where possible. It tests what a user perceives *and* doubles as an accessibility check — if you can't query it by role, a screen reader can't find it either.
- **[AVOID]** Testing that a component "renders without crashing", snapshot tests of whole trees (they're updated blindly when they fail), and asserting on internal state or props.
- Test behavior: user types, user clicks, expected thing appears. `userEvent`, not `fireEvent`.
- Async assertions with `findBy*`/`waitFor`, never `setTimeout`.
- Mock the network with MSW, not the fetching hook — mocking `useQuery` tests nothing.

## E2E with Playwright

**[SHOULD]** A small number of tests covering the flows that make money: signup → login, the core action, checkout. Not a mirror of the unit test suite — E2E is slow and flaky in proportion to how much you write.

- **[SHOULD]** Use `getByRole`/`getByLabel`, and Playwright's auto-waiting locators. `waitForTimeout` is the source of every flaky E2E suite.
- Seed state via API or database, not by clicking through the UI to set it up. UI setup makes every test depend on every other feature.
- Reuse an authenticated `storageState` instead of logging in through the form in each test.
- Run against a real built app, and test at mobile viewport too — that's where the responsive bugs are.
- Trace and screenshot on failure (`trace: 'on-first-retry'`), or CI failures are unfixable.
- **[CONTEXTUAL]** Visual regression testing is valuable but noisy; scope it to a few key components rather than whole pages.

## Accessibility tests

**[SHOULD]** `@axe-core/playwright` or `jest-axe` on the main pages and on every shared component. It's a few lines and catches missing labels, contrast failures, and bad heading order automatically.

```js
const results = await new AxeBuilder({ page }).analyze();
expect(results.violations).toEqual([]);
```

Automated checks catch maybe 30–40% of real accessibility issues — keyboard traps, focus order, and meaningful alt text still need a manual pass. But the 30% is free and prevents regressions.

## CI

- **[SHOULD]** `install (frozen lockfile) → typecheck → lint → test → build`, and a failure in any of them blocks merge. A test suite that isn't enforced is documentation.
- Cache the package store, not `node_modules`.
- **[SHOULD]** Fail on flaky tests rather than adding retries. A retried test that passes on attempt three is hiding a real race condition — usually the same one that will bite in production.
- Run E2E separately from unit/integration so a slow browser suite doesn't gate every push.
- Keep the fast suite under ~2 minutes. Beyond that people stop running it locally, and then it only fails after they've pushed.
- Coverage as a trend, not a gate at an arbitrary number. Chasing 80% produces tests written to touch lines, which are worse than no tests because they create confidence without checking anything.
