# Node.js & Express

**Default classification: [SHOULD]**, except items marked [MUST] (correctness, availability) and [CONTEXTUAL].

## Contents
- [Deprecated / removed Node APIs](#deprecated--removed-node-apis)
- [Async correctness](#async-correctness)
- [Event loop and performance](#event-loop-and-performance)
- [Process lifecycle](#process-lifecycle)
- [Express 5 removals](#express-5-removals)
- [Express structure and middleware](#express-structure-and-middleware)
- [Error handling](#error-handling)
- [HTTP semantics](#http-semantics)
- [Outbound requests](#outbound-requests)

---

## Deprecated / removed Node APIs

| Stale | Current | Why it matters |
|---|---|---|
| `new Buffer(x)` | `Buffer.from(x)` / `Buffer.alloc(n)` | The old constructor could hand you uninitialized memory containing other data. |
| `url.parse(str)` | `new URL(str)` | Legacy parser has known normalization differences that enable SSRF and open-redirect bypasses. |
| `crypto.createCipher` | `crypto.createCipheriv` | The old form derives a key from a password with a fixed, weak KDF and no IV. |
| `fs.exists` | `fs.access` / just attempt the operation and catch | Deprecated for a decade; also a TOCTOU race. |
| `util.promisify(fs.readFile)` | `import { readFile } from 'node:fs/promises'` | Promise APIs are native now. |
| `require('crypto')` | `require('node:crypto')` | Core modules already win over `node_modules` in resolution, so this is not a security fix. The prefix is worth using for clarity, because it bypasses `require.cache` and monkey-patching, and because a few newer builtins (`node:test`, `node:sqlite`) are *only* addressable with it. |
| `domain` module | AsyncLocalStorage | `domain` has been soft-deprecated for years. |
| `process.binding` | public APIs | Internal, unstable. |
| `moment` | `date-fns`, `dayjs`, or `Temporal` (Node 26+) | Moment is in maintenance-only mode by its own maintainers and ships a large mutable-date API. |
| `request` / `request-promise` | native `fetch` (Node 18+) or `undici` | Fully deprecated, unmaintained since 2020. |
| callback-style `fs`, `dns`, `stream` helpers | the `/promises` variants | Mixing callback and promise styles in one file is how you end up with unhandled rejections. |

Use `node:` prefixed imports for all builtins. Prefer native `fetch` over adding `axios` unless the project already uses axios or genuinely needs interceptors.

## Async correctness

**`forEach` does not await.** This is the single most reproduced async bug:

```js
// Broken — returns before any of it finishes, errors vanish
items.forEach(async (item) => { await save(item); });

// Sequential, when order matters or you need backpressure
for (const item of items) { await save(item); }

// Parallel, when they're independent
await Promise.all(items.map((item) => save(item)));
```

**Choose the right combinator.** `Promise.all` **fails fast but does not cancel** — it rejects on the first failure while every other operation keeps running to completion in the background, along with all of its side effects. (`Promise.all` does attach handlers to every input promise, so this doesn't produce unhandled-rejection warnings — the problem is the work continuing, not the warning.) Same for `Promise.race`: the losing promises are not aborted, so a "timeout" built from `race` leaves the slow request running. **Cancellation requires `AbortController`/`AbortSignal` passed into each operation.** `Promise.allSettled` gives you every outcome. `Promise.any` for "first one that works".

**Unbounded parallelism is a self-DoS.** `Promise.all` over 10,000 items opens 10,000 connections. Chunk it, or use a concurrency limiter (`p-limit`), or a queue (BullMQ) if the work is heavy.

**Don't mix `await` and `.then()` in the same function.** Pick one.

**Async errors need `await` to be catchable.** `try { return doAsync() } catch` does not catch — the promise escapes the try block. `return await doAsync()` inside try does.

**Fire-and-forget promises need a `.catch()`.** Otherwise an unhandled rejection terminates the process on modern Node.

## Event loop and performance

Blocking the event loop stalls *every* concurrent request, not just the one doing the work.

- `fs.readFileSync` inside a request handler. Fine at boot; never per-request.
- `bcrypt.hashSync` / `compareSync`. Use the async versions; bcrypt at cost 12 is ~250ms of pure CPU.
- `JSON.parse` on multi-MB payloads, or in a loop.
- Synchronous crypto: `pbkdf2Sync`, `scryptSync`, `randomBytesSync`.
- Regex with catastrophic backtracking on user input (see security reference).
- Deep `JSON.parse(JSON.stringify(obj))` clones — use `structuredClone`.

For genuinely CPU-heavy work (image processing, PDF generation, large exports), move it to a worker thread or a background queue. An HTTP request handler is not the place.

**Memory leaks to watch for:** unbounded `Map`/object caches with no eviction, `setInterval` that is never cleared, event listeners added per-request to a long-lived emitter, closures capturing large buffers, and accumulating arrays in module scope.

## Process lifecycle

**Graceful shutdown is not optional** under Docker, PM2, or Kubernetes. Without it, in-flight requests are killed mid-write and DB connections leak.

```js
const shutdown = async (signal) => {
  logger.info({ signal }, 'shutting down');
  server.close(async () => {
    await Promise.allSettled([mongoose.connection.close(), redis.quit(), queue.close()]);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref(); // force exit if drain hangs
};
['SIGTERM', 'SIGINT'].forEach((s) => process.on(s, () => shutdown(s)));
```

**Never use `uncaughtException` to keep the server alive.** After an uncaught exception the process state is undefined. Log it, flush, and exit — let the supervisor restart you.

**Always handle `unhandledRejection`** for logging, then exit.

**Validate environment at boot.** A schema (zod/envalid) over `process.env`, run once at startup, that throws on missing or malformed values. Never `process.env.X || 'fallback'` for anything security-relevant.

## Express 5 removals

These throw or silently misbehave in Express 5. Models emit them constantly because Express 4 was the norm for a decade.

| Removed | Replacement |
|---|---|
| `app.del(...)` | `app.delete(...)` |
| `res.send(status, body)` / `res.send(body, status)` | `res.status(status).send(body)` |
| `res.json(status, obj)` / `res.json(obj, status)` | `res.status(status).json(obj)` |
| `res.send(status)` | `res.sendStatus(status)` |
| `res.redirect(url, status)` | `res.redirect(status, url)` |
| `res.redirect('back')` / `res.location('back')` | `res.redirect(req.get('Referrer') || '/')` |
| `res.sendfile()` | `res.sendFile()` |
| `req.param(name)` | `req.params.x` / `req.query.x` / `req.body.x` explicitly |
| `app.param(fn)` / `router.param(fn)` | `app.param(name, fn)` |
| `req.acceptsCharset` / `AcceptsEncoding` / `AcceptsLanguage` | pluralized: `acceptsCharsets`, `acceptsEncodings`, `acceptsLanguages` |

**Route syntax changed** (path-to-regexp v8):

- `app.get('*', ...)` → `app.get('/*splat', ...)` or `'{*path}'`
- `'/users/:id?'` → `'/users{/:id}'`
- Regex-in-string patterns are stricter; unescaped `(`, `)`, `[`, `]` now throw.

**`req.query` is a getter and no longer mutable.** Sanitizer middleware that reassigns `req.query` (older `express-mongo-sanitize`, `xss-clean`) breaks on Express 5. Validate into a new object instead of mutating.

**Async handlers no longer need a wrapper in Express 5** — rejected promises reach the error middleware automatically. In Express 4 they do not; an unwrapped `async` handler that throws hangs the request forever. Check the major before deciding whether `express-async-handler` is needed.

**Don't install `body-parser`.** `express.json()` and `express.urlencoded()` are built in.

**Hidden directories now 404** under `express.static` unless you opt in — relevant if you serve `/.well-known/` for ACME/Let's Encrypt: pass `{ dotfiles: 'allow' }`.

## Express structure and middleware

**Order matters and is a common silent bug:**

1. `helmet()`, `cors()` with an explicit origin allowlist
2. `express.json({ limit: '1mb' })`, `express.urlencoded({ extended: true })`
3. request id + logger
4. rate limiter (stricter on `/auth/*`)
5. routes
6. 404 handler
7. error handler (4-arg) — **must be last**

An error handler registered before the routes never fires. Auth middleware registered after the route it protects never fires. Both look fine in review.

**`trust proxy` must match the actual topology — the value is not always `1`.** Without it, `req.ip` is the proxy's address, so rate limiting counts every client as one and `req.secure` is wrong. But setting it too permissively is worse: it lets a client forge `X-Forwarded-For` and bypass IP-based rate limits and allowlists.

- One nginx in front of the app: `app.set('trust proxy', 1)`
- Cloudflare → nginx → app (two hops): `2`, or better, trust by address: `app.set('trust proxy', ['loopback', '172.16.0.0/12', ...cloudflareRanges])`
- Docker with an ingress plus a sidecar: count the hops that actually append to `X-Forwarded-For`
- Directly exposed with no proxy: leave it **off**. `trust proxy: true` on a directly-reachable app means any client can claim any IP.

Verify empirically rather than guessing: log `req.ip` and `req.ips` from the real deployment and confirm the value is the client, not a proxy and not attacker-controlled.

**One giant `app.js` with fifty routes is the default AI output and it is wrong.** Layer it:

```
src/
  routes/         # path → controller wiring only, no logic
  controllers/    # parse req, call service, shape res. Nothing else.
  services/       # business logic. Must not import req/res or express types.
  repositories/   # or models/ — data access only
  middlewares/
  validators/     # zod/joi schemas
  utils/
  config/
```

The hard boundary: **`req` and `res` must not leak below the controller.** A service that takes `req` cannot be tested, reused by a cron job, or called from a queue worker.

## Error handling

Throw typed errors, catch centrally.

```js
class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL', details) {
    super(message);
    this.statusCode = statusCode; this.code = code; this.details = details;
    this.isOperational = true;
  }
}
class NotFoundError extends AppError { constructor(what) { super(`${what} not found`, 404, 'NOT_FOUND'); } }
```

The central handler decides the response shape, logs with the request id, and — critically — **never leaks stack traces or driver error messages to the client in production.** A Mongo duplicate-key error should become `409 { code: 'DUPLICATE_EMAIL' }`, not a raw `E11000` string that reveals your index names.

Keep one response envelope across the whole API. Mixing `{ data }`, `{ result }`, and bare arrays across endpoints forces every frontend call site to be special-cased.

**Missing `return` before a response** is the cause of `ERR_HTTP_HEADERS_SENT`:

```js
if (!user) return res.status(404).json({ ... });   // note the return
res.json(user);
```

## HTTP semantics

Status codes get chosen carelessly. The ones that matter:

- `200` OK, `201` Created (with a `Location` header), `204` No Content for deletes
- `400` malformed/invalid input, `401` not authenticated, `403` authenticated but not allowed, `404` not found
- `409` conflict (duplicate, version mismatch), `422` semantically invalid, `429` rate limited (with `Retry-After`)
- `500` unexpected, `503` dependency down

Returning `200 { success: false }` for errors defeats every HTTP client, retry policy, and monitoring tool in existence.

Other habits worth keeping: `POST` must not be idempotent-by-accident (use an idempotency key for payments), `PATCH` for partial updates rather than `PUT` with the whole document, pagination on every list endpoint with no exception, and `ETag`/`Cache-Control` on read-heavy public endpoints.

## Outbound requests

Every outbound call needs a **timeout**. Without one, a slow upstream holds your connections until the pool is exhausted and your service dies from someone else's outage.

```js
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 10_000);
try {
  const res = await fetch(url, { signal: controller.signal });
  if (!res.ok) throw new AppError(`Upstream ${res.status}`, 502, 'UPSTREAM_ERROR');
  return await res.json();
} finally { clearTimeout(timer); }
```

`fetch` **does not reject on 4xx/5xx** — only on network failure. Checking `res.ok` is mandatory and routinely forgotten.

Add retries with exponential backoff and jitter for idempotent calls only. Add a circuit breaker for a dependency you call on every request. Log the correlation id you sent so upstream failures are traceable.
