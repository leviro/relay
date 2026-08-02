import { Queue, QueueEvents } from "bullmq";
import { v4 as uuidv4 } from "uuid";
import { redisConnection } from "../config/redis.js";
import { COMMAND_QUEUE_NAME } from "../events/channels.js";
import { createSignedCommand } from "../lib/commandAuth.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("command-queue");

export const commandQueue = new Queue(COMMAND_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 1_000 },
    removeOnComplete: { count: 100, age: 60 * 60 * 24 },
    removeOnFail: { count: 100, age: 60 * 60 * 24 * 7 },
  },
});
let commandQueueEvents = null;
let commandQueueEventsReady = null;

commandQueue.on("error", (error) => {
  logger.error({ err: error }, "Worker command queue error");
});

/**
 * Durable API → worker command. The signed payload is retained so a client
 * with Redis access still cannot forge application commands directly.
 */
export async function addWorkerCommand(command, data = null) {
  return commandQueue.add(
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
  if (!commandQueueEventsReady) {
    commandQueueEventsReady = (async () => {
      commandQueueEvents = new QueueEvents(COMMAND_QUEUE_NAME, {
        connection: redisConnection,
      });
      commandQueueEvents.on("error", (error) => {
        logger.error({ err: error }, "Worker command event stream error");
      });
      await commandQueueEvents.waitUntilReady();
      return commandQueueEvents;
    })();
  }
  const events = await commandQueueEventsReady;
  const job = await addWorkerCommand(command, data);
  return job.waitUntilFinished(events, timeoutMs);
}

export async function closeCommandQueue() {
  await commandQueueEvents?.close();
  commandQueueEvents = null;
  commandQueueEventsReady = null;
  await commandQueue.close();
}
