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
  return queueFor(command).add(
    command,
    { command, payload: createSignedCommand(command, Date.now(), data) },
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

export async function closeCommandQueue() {
  await Promise.allSettled(
    [...queueEvents.values()].map((events) => events.close()),
  );
  queueEvents.clear();
  queueEventsReady.clear();
  await Promise.all([commandQueue.close(), contactValidationQueue.close()]);
}
