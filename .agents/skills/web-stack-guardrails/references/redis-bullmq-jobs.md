# Redis, BullMQ & Scheduled Jobs

Background work is where correctness bugs hide, because failures are invisible — nobody is watching a request time out. The three that matter most: **jobs run more than once**, **jobs disappear silently**, and **two instances run the same cron**.

## Contents
- [The delivery guarantee](#the-delivery-guarantee)
- [Job idempotency](#job-idempotency)
- [Retries and backoff](#retries-and-backoff)
- [Stalled jobs and lock duration](#stalled-jobs-and-lock-duration)
- [Queue and job configuration](#queue-and-job-configuration)
- [Workers](#workers)
- [Graceful shutdown](#graceful-shutdown)
- [Repeatable jobs and cron](#repeatable-jobs-and-cron)
- [Distributed locking](#distributed-locking)
- [Failure handling and dead letters](#failure-handling-and-dead-letters)
- [Redis configuration](#redis-configuration)
- [Redis as a cache](#redis-as-a-cache)

---

## The delivery guarantee

**[MUST] BullMQ is at-least-once, not exactly-once.** A job can run twice: the worker crashed after doing the work but before acking, the lock expired mid-processing and another worker picked it up, or a retry fired on a job that had actually succeeded.

Every design decision below follows from that. "Exactly-once effects" are achieved by making the handler idempotent, never by assuming the queue won't redeliver.

## Job idempotency

**[MUST]** Two layers, and you want both.

**Deduplication at enqueue time** — give the job a deterministic id so the same logical work can't be queued twice:

```js
await queue.add('sync-booking', { bookingId }, {
  jobId: `sync-booking-${bookingId}-${version}`,   // note: hyphens, not colons
});
```

Three constraints on custom job ids that break code which looks fine:

- **[MUST] No `:` in a custom `jobId`.** BullMQ uses `:` as its own Redis key separator, so an id containing one is split into two segments and the job is not where you think it is. Use `-` or `_`, or hash the logical key: `createHash('sha256').update(logicalKey).digest('hex')`.
- **[MUST] A `jobId` cannot be digits only.** `"12345"` collides with the auto-generated counter format and throws `Custom Id cannot be integers`. Prefix it: `order-12345`.
- **[MUST] `jobId` dedup only holds while the job is still in the queue.** A job that has been removed — including by the `removeOnComplete`/`removeOnFail` settings recommended below — is **no longer treated as a duplicate**, so the same id can be added again. This means `jobId` gives you *in-flight* dedup, not durable "this work happened once" dedup. If the guarantee has to survive completion, it must live in your database (a unique index on an idempotency key), not in the queue.

The id must also encode everything that makes the job distinct — `sync-booking-${bookingId}` alone means a legitimate second sync after an update gets silently dropped.

**[CONTEXTUAL]** BullMQ also has a first-class `deduplication` option (`{ deduplication: { id, ttl } }`) that holds a dedup window independent of job lifetime. It's the better tool when the window you want is time-based rather than queue-state-based.

**Idempotency in the handler** — assume it runs twice anyway. The naive version of this is a trap:

```js
// BROKEN — a claimed-but-unfinished job is stuck forever.
const payment = await Payment.findOneAndUpdate(
  { _id: paymentId, status: 'pending' },
  { $set: { status: 'processing' } },
  { returnDocument: 'after' },
);
if (!payment) return { skipped: 'already processed' };
```

If the worker dies *after* the transition to `processing` and *before* finishing the work, the retry finds `status: 'processing'`, concludes "someone else has it", and returns. Nobody ever completes it, and nothing errors. Claiming work must therefore be a **lease with an expiry**, not a one-way flag:

```js
const attemptId = randomUUID();
const now = new Date();
const leaseUntil = new Date(now.getTime() + 5 * 60_000);   // > worst-case duration

const payment = await Payment.findOneAndUpdate(
  {
    _id: paymentId,
    $or: [
      { status: 'pending' },
      { status: 'processing', leaseUntil: { $lt: now } },   // expired claim — reclaim it
    ],
  },
  { $set: { status: 'processing', attemptId, leaseUntil, startedAt: now } },
  { returnDocument: 'after' },
);
if (!payment) return { skipped: 'actively held by another attempt' };

try {
  await doTheWork(payment, { idempotencyKey: `payment-${paymentId}` });  // provider-side key too
  await Payment.updateOne(
    { _id: paymentId, attemptId },        // only the holder may complete it
    { $set: { status: 'succeeded' }, $unset: { leaseUntil: 1 } },
  );
} catch (err) {
  await Payment.updateOne({ _id: paymentId, attemptId }, { $set: { status: 'pending' }, $unset: { leaseUntil: 1 } });
  throw err;                              // let BullMQ retry
}
```

**[MUST]** The lease must be longer than the worst-case processing time, or two workers legitimately run at once — which is survivable only because the external call also carries an idempotency key. That belt-and-braces pairing is the point: the lease reduces double work, the provider-side key makes double work harmless, and reconciliation catches whatever still slips through.

**[MUST]** `attemptId` in the completion filter matters: without it, a worker whose lease expired can still overwrite the state set by the worker that actually finished.

The general pattern: make the state transition itself the lock, and make every claim reclaimable. Guards to prefer over "check then act": a conditional update, a unique index on an idempotency key, or an outbox row.

**[AVOID]** Side effects that can't be made idempotent placed inside a retried job — sending an email, charging a card, posting to a third party. Wrap them: record intent first, perform, record completion, and check the completion record on entry.

## Retries and backoff

**[MUST]** Configure them explicitly; the defaults (`attempts: 1`) mean a transient network blip permanently loses the job.

```js
{
  attempts: 5,
  backoff: { type: 'exponential', delay: 1000 },   // 1s, 2s, 4s, 8s, 16s
  removeOnComplete: { age: 3600, count: 1000 },
  removeOnFail: { age: 7 * 24 * 3600 },
}
```

- **[SHOULD]** Add jitter for jobs that fan out, or a downstream outage produces a synchronized retry stampede when it recovers. BullMQ supports a custom backoff strategy on the worker for this.
- **[MUST]** Distinguish retryable from permanent failures. A 400 from an upstream API will fail identically five times; a 503 won't. Throw an `UnrecoverableError` (BullMQ has one) for permanent failures so they go straight to failed instead of burning the retry budget.
- **[MUST]** `removeOnComplete`/`removeOnFail` — without them, completed jobs accumulate in Redis forever and eventually the memory bill or the eviction policy kills you. Keep failed jobs longer than completed ones; that's your debugging surface.

## Stalled jobs and lock duration

**[MUST]** A worker holds a lock on a job and renews it while processing. If the job takes longer than `lockDuration` without renewal, BullMQ considers it **stalled** and hands it to another worker — while the first one is still running it. That's the classic "why did this job run twice" answer.

Causes:
- `lockDuration` (default 30s) shorter than the real processing time.
- **A blocked event loop.** Lock renewal is a timer; a synchronous CPU-heavy stretch inside the handler prevents renewal, so a job that is actively running gets declared stalled.

Fixes:
- Set `lockDuration` above the realistic p99 duration of the job, and `maxStalledCount` deliberately (default 1).
- For genuinely long jobs, call `job.extendLock()` or emit progress periodically.
- Move CPU-heavy work off the event loop (worker threads, or BullMQ's sandboxed processors — a separate file path passed to `new Worker()`), so lock renewal keeps ticking.
- Never `await` something unbounded inside a handler without a timeout.

## Queue and job configuration

- **[SHOULD]** One queue per work type, not one queue for everything — different concurrency, different retry policy, different priority, and one poisoned job type can't starve the others.
- `priority` is supported but expensive at scale; prefer separate queues over heavy priority use.
- `delay` for scheduled one-offs (a reminder 24h from now) instead of a cron that polls.
- **[SHOULD]** Job payloads are JSON in Redis. Keep them **small** — pass an id, not the document. A payload with a base64 image in it will bloat Redis and slow every queue operation. Also: `Date` objects, `ObjectId`s, `Buffer`s, and class instances do not survive serialization intact; pass strings.
- **[MUST]** Never put secrets in job data. It's readable by anyone with Redis access and shows up in dashboards.
- `FlowProducer` for parent/child dependencies rather than a job that enqueues the next job and hopes.

## Workers

- **[SHOULD]** Set `concurrency` deliberately. The default is 1 (serial), which surprises people who expect parallelism; setting it to 50 on a job that opens a DB connection each time exhausts the pool. Match it to the bottleneck: DB pool size, upstream rate limit, or CPU.
- **[SHOULD]** Rate-limit workers hitting a third-party API: `limiter: { max: 10, duration: 1000 }`, matched to the provider's documented limit, not guessed.
- **[MUST]** Attach `worker.on('failed')` and `worker.on('error')` handlers that log with the job id and data. A worker with no error listener fails silently, and `error` (connection-level problems) is the one people forget.
- Run workers as **separate processes** from the API. A CPU-heavy job in the API process adds latency to every request, and you can't scale them independently.
- Don't share one Redis connection between a Queue and a Worker in blocking mode — BullMQ needs its own connections (`maxRetriesPerRequest: null` on the worker's ioredis instance).

## Graceful shutdown

**[MUST]** On `SIGTERM`, `await worker.close()` before exiting. Without it, in-flight jobs are killed mid-write; they'll be redelivered as stalled, which is survivable only because you made them idempotent.

```js
process.on('SIGTERM', async () => {
  await worker.close();          // stops taking new jobs, waits for active ones
  await queue.close();
  await connection.quit();
  process.exit(0);
});
```

Set the orchestrator's grace period (PM2 `kill_timeout`, Kubernetes `terminationGracePeriodSeconds`, Docker `--stop-timeout`) **longer than the longest job**, or the platform SIGKILLs you mid-drain and the graceful shutdown code never finishes.

## Repeatable jobs and cron

**[MUST]** Use the queue's scheduler (`upsertJobScheduler` in current BullMQ; `repeat` in older versions) rather than `node-cron` or `setInterval` inside the app process, for one reason: **with two app instances, `node-cron` runs the job twice.** Under PM2 cluster mode with 4 workers, four times.

- **[MUST]** Repeatable job definitions are **persisted in Redis**. Changing the cron expression in code creates a *new* schedule and leaves the old one running — you now have two. Use a stable scheduler id so the upsert replaces rather than adds, and periodically audit `getJobSchedulers()` against what the code declares. This is the most common "why is this email sending twice a day" cause.
- Always set the `tz` explicitly. A server in UTC running a "9am" report sends it at noon Cairo time, and it shifts again with DST.
- Cron jobs should enqueue work, not do it — a scheduler tick that fans out 5,000 individual jobs is resumable and observable; one job that loops over 5,000 records for 40 minutes is neither.
- **[SHOULD]** Missed executions: if the app was down at the scheduled time, BullMQ does not backfill. If the job matters (billing, reconciliation), make it query for "everything not yet processed" rather than "everything from the last hour", so a missed run self-heals.
- Overlap: a job scheduled every 5 minutes that takes 7 minutes will overlap. Guard with a lock or a "skip if previous still running" check.

## Distributed locking

**[CONTEXTUAL]** When you genuinely need "only one of these across the whole cluster" outside the queue:

- A simple `SET key value NX PX ttl` lock covers the common case, **but only if** the release checks the value matches (a Lua script comparing and deleting) — otherwise you release someone else's lock after your TTL expired.
- **[MUST]** The TTL must exceed the work duration, and the work must still be safe if the lock expires early. A lock is a performance optimization, not a correctness guarantee, unless you use a fencing token.
- Redlock across multiple independent Redis nodes exists and is contested; for a single-Redis setup it adds complexity without adding much. For anything where double-execution is genuinely unacceptable (money), use a database transaction or a unique constraint, not a Redis lock.

## Failure handling and dead letters

- **[MUST]** BullMQ has a failed set, not a dead-letter queue. Jobs that exhaust retries sit there until removed — **so something has to look at them.** An alert on failed-count crossing a threshold, not a dashboard nobody opens.
- **[SHOULD]** Bull Board or Taskforce for inspection, mounted behind authentication. A queue dashboard on a public path exposes job payloads and lets anyone retry or delete jobs.
- Log the job id, name, attempt number, and the full error on failure. `job.log()` attaches messages to the job itself, which survives for debugging.
- Provide a way to **replay** failed jobs after fixing the bug — and make sure replaying is safe, which loops back to idempotency.
- Track queue depth as a metric. A queue growing monotonically means the workers can't keep up, and you want to know before the users do.

## Redis configuration

- **[MUST] `maxmemory-policy` matters enormously.** If Redis is shared between BullMQ and a cache, an eviction policy of `allkeys-lru` will happily **evict your jobs**. Either use `noeviction` and monitor memory, or — better — run **separate Redis instances/databases for the queue and the cache**, with different policies. This is a real, silent data-loss bug.
- Persistence: BullMQ state lives in Redis. If jobs are important, enable AOF (`appendonly yes`) — with RDB-only snapshots you lose everything since the last save on a crash.
- Set a `maxmemory` so Redis doesn't get OOM-killed by the host.
- **[MUST]** Redis must not be reachable from the internet. Bind to localhost or a private network, set `requirepass`, use TLS if it crosses a network, and rename or disable dangerous commands on a shared host.
- **[MUST]** To namespace keys, use BullMQ's own `prefix` option on the Queue/Worker — **not** ioredis's `keyPrefix`, which BullMQ documents as incompatible and which silently breaks its Lua scripts.
- Watch for blocking commands (`KEYS`, big `SMEMBERS`, unbounded `LRANGE`) — Redis is single-threaded and one slow command stalls everything, including job processing.

## Redis as a cache

- **[MUST]** Every cache key gets a TTL. A key without one is a memory leak with extra steps.
- Namespaced, versioned keys (`v2:user:123:profile`) so a schema change invalidates cleanly by bumping the prefix instead of scanning.
- **[MUST]** A cache read failure must not fail the request. Wrap in try/catch and fall through to the source of truth — a Redis blip should degrade performance, not availability.
- **Invalidate on write**, and accept that cache invalidation across multiple writers is genuinely hard: prefer short TTLs plus write-through over elaborate invalidation graphs.
- **Stampede protection**: when a hot key expires, every concurrent request rebuilds it simultaneously. Use a short lock around the rebuild, or serve stale while one request refreshes.
- Never cache per-user data under a key that isn't user-scoped. Serving one user's cached dashboard to another is a data breach, and it happens through a missing `:${userId}` in a key.
- `SCAN`, never `KEYS`, in anything that runs against production.
