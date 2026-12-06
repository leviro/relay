// Run both phases against a disposable, authenticated, loopback Redis instance.
import assert from "node:assert/strict";
import { once } from "node:events";
import { Queue, QueueEvents, RedisConnection, Worker } from "bullmq";
import Redis from "ioredis";
import {
  redisCompatibility,
  redisVersionFromInfo,
} from "../src/lib/redisVersion.js";

const [phase, runId] = process.argv.slice(2);
assert.ok(phase === "seed" || phase === "verify", "Choose seed or verify");
assert.match(runId ?? "", /^[a-z0-9-]{8,48}$/, "Use a unique run ID");
const port = Number(process.env.REDIS_PORT);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536, "Set REDIS_PORT");
const password = process.env.REDIS_PASSWORD;
assert.ok(password, "Set REDIS_PASSWORD for the disposable instance");

const queueName = `relay-redis-check-${runId}`;
const connection = {
  host: "127.0.0.1",
  port,
  password,
  maxRetriesPerRequest: null,
};
const client = new Redis({ ...connection, enableReadyCheck: false });
const options = { connection: client, skipVersionCheck: true };
const queue = new Queue(queueName, options);
const scheduleId = "backup-schedule";
const jobId = "delayed-job";
const delayMs = 5_000;

async function checkServer(client) {
  const version = redisVersionFromInfo(await client.info("server"));
  assert.ok(version, "Missing redis_version in INFO");
  assert.equal(
    redisCompatibility(
      version,
      RedisConnection.minimumVersion,
      RedisConnection.recommendedMinimumVersion,
    ),
    "supported",
    `Redis ${version} does not meet BullMQ's recommended minimum`,
  );
  assert.deepEqual(await client.config("GET", "maxmemory-policy"), [
    "maxmemory-policy",
    "noeviction",
  ]);
  assert.deepEqual(await client.config("GET", "appendonly"), [
    "appendonly",
    "yes",
  ]);
  const anonymous = new Redis({
    host: connection.host,
    port,
    protocol: 2,
    enableReadyCheck: false,
    retryStrategy: () => null,
  });
  try {
    await assert.rejects(
      anonymous.ping(),
      /NOAUTH/,
      "Redis accepted an unauthenticated request",
    );
  } finally {
    anonymous.disconnect();
  }
  return version;
}

async function seed() {
  assert.equal(await queue.getJob(jobId), undefined, "Use a fresh run ID");
  const delayed = await queue.add(
    "send-test",
    { runId },
    {
      jobId,
      delay: delayMs,
      attempts: 2,
      backoff: { type: "fixed", delay: 250 },
    },
  );
  assert.equal(await delayed.getState(), "delayed");
  await queue.upsertJobScheduler(
    scheduleId,
    { pattern: "0 0 * * *", tz: "UTC" },
    { name: "backup-test" },
  );
  console.log(
    "Seeded a delayed job and a recurring scheduler. Restart Redis, then run verify with the same ID.",
  );
}

async function checkPubSub(client) {
  const subscriber = client.duplicate();
  try {
    await subscriber.subscribe(queueName);
    const [message] = await Promise.all([
      once(subscriber, "message", { signal: AbortSignal.timeout(delayMs) }),
      client.publish(queueName, runId),
    ]);
    assert.deepEqual(message, [queueName, runId]);
  } finally {
    subscriber.disconnect();
  }
}

async function verify(client) {
  const job = await queue.getJob(jobId);
  assert.ok(job, "Delayed job did not survive the restart");
  assert.equal(await job.getState(), "delayed");
  assert.equal(job.data.runId, runId);
  assert.equal(
    (await queue.getJobScheduler(scheduleId))?.pattern,
    "0 0 * * *",
    "Recurring schedule did not survive the restart",
  );
  await checkPubSub(client);

  const events = new QueueEvents(queueName, options);
  const worker = new Worker(
    queueName,
    async (queuedJob) => {
      if (queuedJob.name !== "send-test") return;
      if (queuedJob.attemptsMade === 0) throw new Error("Check BullMQ retry");
      return queuedJob.data.runId;
    },
    options,
  );
  try {
    assert.equal(await job.waitUntilFinished(events, 15_000), runId);
    assert.equal((await queue.getJob(jobId)).attemptsMade, 2);
  } finally {
    await worker.close();
    await events.close();
  }
  await queue.obliterate();
  console.log(
    "Verified BullMQ Lua and stream events, delayed processing, retry, scheduling, persistence, and ioredis Pub/Sub.",
  );
}

// A broken candidate may leave a blocking worker or infinite connection retries.
const timeout = setTimeout(() => {
  console.error("Redis compatibility check timed out");
  process.exit(1);
}, 30_000);
try {
  const version = await checkServer(client);
  console.log(
    `Redis ${version} accepted authentication and uses AOF and noeviction.`,
  );
  if (phase === "seed") await seed();
  else await verify(client);
} finally {
  await queue.close();
  client.disconnect();
  clearTimeout(timeout);
}
