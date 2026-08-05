# Observability

If the only way to know something broke is a user telling you, the system is not observable. The three pillars in priority order for a small team: **structured logs with correlation**, **health endpoints that mean something**, and **alerts on symptoms**.

## Contents
- [Structured logging](#structured-logging)
- [Redaction](#redaction)
- [Correlation IDs](#correlation-ids)
- [What to log and what not to](#what-to-log-and-what-not-to)
- [Health, ready, live](#health-ready-live)
- [Error tracking](#error-tracking)
- [Metrics](#metrics)
- [Tracing](#tracing)
- [Alerting](#alerting)
- [Cost and volume](#cost-and-volume)

---

## Structured logging

**[MUST]** JSON logs with a level, not `console.log` with string concatenation. `console.log('user ' + id + ' failed: ' + err)` cannot be filtered, aggregated, or searched by field, and it's the default output of generated code.

**Pino** for Node — fast enough that logging isn't a performance consideration.

```js
import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: { service: 'api', env: process.env.NODE_ENV },
  // pretty-print in dev only; JSON in production so the collector can parse it
  transport: process.env.NODE_ENV !== 'production'
    ? { target: 'pino-pretty' } : undefined,
});
```

**[SHOULD]** Log objects, not interpolated strings:

```js
logger.error({ err, bookingId, hotelId, attempt }, 'booking sync failed');
```

Pino serializes `err` properly (message, stack, code) under the `err` key. `logger.error(err.message)` throws away the stack, which is the only part you need at 3am.

**[SHOULD]** Levels with actual meaning:
- `fatal` — process is going down
- `error` — an operation failed and someone should look
- `warn` — degraded but handled (a retry fired, a fallback was used)
- `info` — significant business events (order created, payment captured, user registered)
- `debug` — off in production

The common failure is everything at `info`, which makes `info` useless, or everything at `error`, which makes alerting impossible.

**[SHOULD]** Log to **stdout**. Let PM2, Docker, or systemd handle files and rotation. An app writing its own log files and rotating them is duplicating infrastructure and will eventually fill a disk (see `deployment.md` on `pm2-logrotate`).

## Redaction

**[MUST]** Configure redaction *at the logger*, not at each call site — relying on developers to remember is how tokens end up in logs.

```js
pino({
  redact: {
    paths: [
      'req.headers.authorization', 'req.headers.cookie',
      'password', '*.password', 'newPassword',
      'token', '*.token', 'refreshToken', 'accessToken', 'apiKey',
      'card', 'cardNumber', 'cvv', 'otp',
      'req.body.password', 'req.body.token',
    ],
    censor: '[REDACTED]',
  },
});
```

Also:
- **[MUST]** Never log full request bodies of auth, payment, or profile endpoints.
- **[MUST]** Never log full JWTs — a logged token is a valid credential sitting in a log aggregator with different access controls than your database.
- Third-party API responses can contain PII; log the status and a request id, not the body.
- Redact in error tracking too (Sentry has its own `beforeSend` scrubbing) — the stack trace's local variables often contain the secret.
- For a product handling personal data under GDPR/PDPL, logs are personal data. They need a retention period and a deletion path.

## Correlation IDs

**[MUST]** Every log line from one request carries the same id, and that id travels to background jobs and outbound calls. Without it, logs from a clustered app under load are unreadable — interleaved lines from twenty concurrent requests.

`AsyncLocalStorage` is the clean way, because it doesn't require threading the id through every function signature:

```js
const als = new AsyncLocalStorage();

app.use((req, res, next) => {
  const id = req.get('x-request-id') ?? randomUUID();
  res.setHeader('x-request-id', id);
  als.run({ requestId: id, userId: req.user?.id }, next);
});

// logger mixin picks it up automatically on every call
pino({ mixin: () => als.getStore() ?? {} });
```

**[MUST]** Propagate it across boundaries:
- Into queue jobs: put `requestId` in the job data and restore it in the worker.
- Into outbound HTTP: send it as `x-request-id` so the upstream logs correlate too.
- Into the response header, so a user reporting a bug can give you the exact id.

**[SHOULD]** Accept an inbound `x-request-id` from your own proxy (nginx `$request_id`) rather than always generating a new one — then the nginx access log and the app log join up.

## What to log and what not to

**Log:**
- One structured line per request: method, path, status, duration, request id, user id. Use `pino-http`, not a hand-rolled middleware.
- Every error with full context and the stack.
- Business events worth counting later: signup, order, payment, subscription change.
- External call failures with the upstream name, status, and duration.
- Job start/finish/fail with job id and attempt.
- Startup: version, commit sha, config summary (redacted). Knowing which build is running is surprisingly hard without this.

**Don't log:**
- Inside tight loops — a log line per item over 50k items is a self-DoS.
- Success at `info` for every internal function call. That's `debug`.
- The same error at three levels of the stack as it propagates. Log where you handle it, add context where you rethrow.
- Anything in the redaction list above.

## Health, ready, live

**[MUST]** These are three different questions and conflating them causes real outages.

| Endpoint | Question | Checks | Failure means |
|---|---|---|---|
| `/live` | Is the process alive? | nothing — return 200 | restart the process |
| `/ready` | Can it serve traffic? | DB ping, Redis ping, migrations applied | stop routing traffic here |
| `/health` | Cheap public uptime check | nothing heavy | page someone |

**[MUST]** `/live` must **not** check dependencies. If a liveness probe fails because the database is down, the orchestrator restarts every instance in a loop — turning a recoverable database blip into a full outage. This is a well-known and frequently-repeated mistake.

**[MUST]** `/ready` must be checked *before* the process accepts traffic (PM2 `wait_ready`, k8s readinessProbe), and must start failing on shutdown *before* the server stops accepting connections, so the load balancer drains first.

```js
app.get('/live', (_, res) => res.sendStatus(200));

app.get('/ready', async (_, res) => {
  if (shuttingDown) return res.status(503).json({ status: 'draining' });
  const checks = await Promise.allSettled([pingMongo(), pingRedis()]);
  const ok = checks.every(c => c.status === 'fulfilled');
  res.status(ok ? 200 : 503).json({ status: ok ? 'ready' : 'degraded', checks });
});
```

**[SHOULD]** Keep dependency checks cheap and cached for a few seconds — a readiness probe hitting the database every second from N instances is its own load.

**[MUST]** Don't expose version numbers, dependency hostnames, or connection strings in a public health response. That's reconnaissance.

## Error tracking

**[SHOULD]** Sentry (or GlitchTip if self-hosting) rather than grepping logs. Logs tell you an error happened; error tracking tells you it's happened 400 times to 30 users since the deploy 20 minutes ago.

- **[SHOULD]** Set `release` to the commit sha and `environment`. Without release tracking you can't tell "new bug" from "old bug", which is the main thing you want to know after a deploy.
- Attach the user id and request id as context (not the email — see redaction).
- **[SHOULD]** Filter noise aggressively or the tool becomes ignorable: browser extension errors, `ResizeObserver loop limit exceeded`, network errors from users going offline, bot traffic. An alert channel with 200 daily notifications is an alert channel nobody reads.
- Report **operational** errors differently from bugs — a validation 400 is not an incident. Only send unhandled and 5xx-class errors.
- Source maps uploaded at build time and **not** served publicly, or minified stacks are useless.
- Capture unhandled rejections and uncaught exceptions explicitly.

## Metrics

**[CONTEXTUAL]** For a small product, logs plus error tracking cover most needs. Add metrics when you need to answer "is it getting slower" or "how many are in the queue" continuously.

`prom-client` exposing `/metrics` (behind auth or on an internal port), scraped by Prometheus, or push to whatever the host provides.

The four that matter most (RED + saturation):
- **Rate** — requests/sec by route and status
- **Errors** — 5xx rate, as a proportion
- **Duration** — p50/p95/p99 latency, as a histogram not an average (averages hide the tail that users feel)
- **Saturation** — event loop lag, heap used, DB pool in-use, **queue depth**

**[MUST]** Queue depth and job failure rate are the highest-value metrics in a system with background work — they're the only way to notice that jobs stopped processing, because nothing errors when a worker silently dies.

**[MUST]** Bound your label cardinality. A metric labelled with user id or raw URL path (`/users/12345`) creates a new time series per value and will take down the metrics backend. Use the route *pattern* (`/users/:id`).

Business metrics are worth as much as technical ones: orders/hour, signups/day, payment success rate. A drop in payment success rate is a better outage signal than CPU.

## Tracing

**[CONTEXTUAL]** Worth it once a request crosses several services or a request → queue → worker → third-party chain gets hard to reason about. OpenTelemetry auto-instrumentation for Express/Mongo/Redis is a few lines and gives you spans without touching handler code.

- **[MUST]** Propagate context across the queue boundary manually — auto-instrumentation doesn't follow a job from producer to worker unless you inject and extract the trace context in the job data. Without it the trace stops at the enqueue and you've lost the part you actually wanted.
- Sample rather than tracing everything (1–10% plus always-on for errors), or the cost and volume are unreasonable.
- Add span attributes for the domain ids (booking id, order id) so a trace is findable from a support ticket.

## Alerting

**[MUST]** Alert on **symptoms users feel**, not causes. "5xx rate above 1% for 5 minutes" and "checkout success rate dropped" are actionable. "CPU above 80%" usually isn't — it may be entirely normal.

The minimum set for a production app:
- Error rate above a threshold (rate, not count — count alerts fire on traffic spikes)
- p95 latency above a threshold
- `/ready` failing on any instance
- Queue depth growing monotonically, or job failure rate up
- Payment/webhook failure rate up
- Disk above 80%, and certificate expiring in under 14 days — both are boring and both take sites down
- Scheduled job did not run (a **dead man's switch**: alert on the *absence* of a heartbeat, since a cron that stops firing produces no error at all)

**[SHOULD]** Every alert has an owner and a documented first action. An alert nobody knows how to respond to gets muted, and then the real one gets muted with it.

Route by severity: page for user-facing outage, a channel message for degradation, a daily digest for everything else.

## Cost and volume

- **[SHOULD]** Sample high-volume logs (access logs of health checks, for example — exclude them entirely).
- Set log retention deliberately: 7–14 days hot for debugging, longer cold storage only if there's a compliance reason.
- Debug logging left on in production is the most common cause of a surprise logging bill and a full disk.
- Log volume is a rough proxy for how much you'll pay to be able to debug — spend it on errors and business events, not on `info` lines confirming that things worked.
