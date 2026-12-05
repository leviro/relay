/**
 * Webhook delivery queue (BullMQ).
 *
 * Its own queue, for the same reason Telegram and backups have theirs: the
 * `messages` queue is throttled to 30/minute for WhatsApp ban-safety and stalls
 * whenever the Baileys socket is down. A webhook has neither constraint, and an
 * event about a *failed* send must not queue behind the very outage that caused
 * it.
 *
 * Retries are generous (6 attempts, exponential from 5s ≈ up to 5 minutes)
 * because the usual failure is the receiver restarting, not the request being
 * wrong. Failures are kept for a week so an operator can see what happened to a
 * delivery they were expecting.
 */

import { Queue } from "bullmq";
import { bullMqConnectionOptions } from "../config/redis.js";
import { WEBHOOK_QUEUE_NAME } from "../events/webhookEvents.js";
import { createLogger } from "../lib/logger.js";
import { getCorrelationId } from "../lib/requestContext.js";

const logger = createLogger("webhook-queue");

export const webhookQueue = new Queue(WEBHOOK_QUEUE_NAME, {
  ...bullMqConnectionOptions(),
  defaultJobOptions: {
    attempts: 6,
    backoff: { type: "exponential", delay: 5_000 },
    removeOnComplete: { count: 500, age: 60 * 60 * 24 },
    removeOnFail: { count: 500, age: 60 * 60 * 24 * 7 },
  },
});

webhookQueue.on("error", (err) => logger.error({ err }, "Webhook queue error"));

/**
 * @param {{webhookId: string, event: string, deliveryId: string,
 *   payload: object, occurredAt: string}} delivery
 */
export async function addWebhookDelivery(delivery) {
  const requestId = delivery.requestId ?? getCorrelationId();
  // The delivery id is generated once per (webhook, event) pair at dispatch
  // time and reused as the job id, so a retried enqueue cannot produce two
  // POSTs of the same event to the same endpoint while the first is in flight.
  return webhookQueue.add(
    delivery.event,
    requestId ? { ...delivery, requestId } : delivery,
    {
      jobId: `delivery-${delivery.deliveryId}`,
    },
  );
}

export async function closeWebhookQueue() {
  await webhookQueue.close();
}

export default webhookQueue;
