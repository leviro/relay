import { Queue, QueueEvents } from "bullmq";
import { v4 as uuidv4 } from "uuid";
import { bullMqConnectionOptions } from "../config/redis.js";
import {
  COMMAND_QUEUE_NAME,
  COMMANDS,
  CONTACT_VALIDATION_QUEUE_NAME,
} from "../events/channels.js";
import { createSignedCommand } from "../lib/commandAuth.js";
import { createLogger } from "../lib/logger.js";
import { getCorrelationId } from "../lib/requestContext.js";

const logger = createLogger("command-queue");

function queueOptions() {
  return {
    ...bullMqConnectionOptions(),
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 1_000 },
      removeOnComplete: { count: 100, age: 60 * 60 * 24 },
      removeOnFail: { count: 100, age: 60 * 60 * 24 * 7 },
    },
  };
}

export const commandQueue = new Queue(COMMAND_QUEUE_NAME, queueOptions());
export const contactValidationQueue = new Queue(
  CONTACT_VALIDATION_QUEUE_NAME,
  queueOptions(),
);
const queueEvents = new Map();
const queueEventsReady = new Map();

function queueFor(command) {
  return command === COMMANDS.VALIDATE_CONTACTS
    ? contactValidationQueue
    : commandQueue;
}

for (const [queue, label] of [
  [commandQueue, "Worker command"],
  [contactValidationQueue, "Contact validation"],
]) {
  queue.on("error", (error) => {
    logger.error({ err: error }, `${label} queue error`);
  });
}

async function eventsFor(queue) {
  const queueName = queue.name;
  if (!queueEventsReady.has(queueName)) {
    queueEventsReady.set(
      queueName,
      (async () => {
        const events = new QueueEvents(queueName, {
          ...bullMqConnectionOptions(),
        });
        events.on("error", (error) => {
          logger.error({ err: error, queueName }, "Worker event stream error");
        });
        await events.waitUntilReady();
        queueEvents.set(queueName, events);
        return events;
      })(),
    );
  }
  return queueEventsReady.get(queueName);
}

/**
 * Durable API → worker command. The signed payload is retained so a client
 * with Redis access still cannot forge application commands directly.
 */
export async function addWorkerCommand(command, data = null) {
  const requestId = getCorrelationId();
  return queueFor(command).add(
    command,
    {
      command,
      payload: createSignedCommand(command, Date.now(), data),
      ...(requestId ? { requestId } : {}),
    },
    { jobId: `command-${uuidv4()}` },
  );
}

export async function runWorkerCommand(
  command,
  data = null,
  timeoutMs = 20_000,
) {
  const queue = queueFor(command);
  const events = await eventsFor(queue);
  const job = await addWorkerCommand(command, data);
  return job.waitUntilFinished(events, timeoutMs);
}

/**
 * Whether a contact-validation run is in flight, and how far along it is.
 *
 * The page used to learn this only from Socket.IO events, so anything that
 * happened while it was not listening — a reload, a navigation, a socket that
 * dropped and came back — was simply lost, and the operator had to refresh to
 * discover the run had finished. BullMQ already holds the answer; this reads
 * it.
 *
 * Never throws: a Redis hiccup should leave the page saying "not running",
 * not break it.
 *
 * @returns {Promise<{active: boolean, current: number, total: number, queued: number}>}
 */
export async function getContactValidationStatus() {
  try {
    const [active, waiting] = await Promise.all([
      contactValidationQueue.getJobs(["active"], 0, 10),
      contactValidationQueue.getJobCounts("waiting", "delayed"),
    ]);
    const queued = (waiting?.waiting ?? 0) + (waiting?.delayed ?? 0);
    // One run at a time — the worker's concurrency is 1 — so the first active
    // job is the run.
    const running = active?.[0] ?? null;
    const progress =
      running?.progress && typeof running.progress === "object"
        ? running.progress
        : {};
    return {
      active: Boolean(running) || queued > 0,
      current: Number(progress.current) || 0,
      total: Number(progress.total) || 0,
      queued,
    };
  } catch (error) {
    logger.warn({ err: error }, "Could not read contact validation status");
    return { active: false, current: 0, total: 0, queued: 0 };
  }
}

export async function closeCommandQueue() {
  await Promise.allSettled(
    [...queueEvents.values()].map((events) => events.close()),
  );
  queueEvents.clear();
  queueEventsReady.clear();
  await Promise.all([commandQueue.close(), contactValidationQueue.close()]);
}
