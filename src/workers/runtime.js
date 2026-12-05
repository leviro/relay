import { Worker } from "bullmq";
import { bullMqConnectionOptions, createRedisPubSub } from "../config/redis.js";
import {
  CHANNELS,
  COMMAND_QUEUE_NAME,
  COMMANDS,
  CONTACT_VALIDATION_QUEUE_NAME,
} from "../events/channels.js";
import { WEBHOOK_QUEUE_NAME } from "../events/webhookEvents.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { BACKUP_QUEUE_NAME } from "../queues/backupQueue.js";
import { TELEGRAM_QUEUE_NAME } from "../queues/telegramQueue.js";
import { startWorkerHeartbeat } from "../services/health.js";
import { setNotificationPublisher } from "../services/notifications.js";
import { reconcileBullMessageJobs } from "../services/queue.js";
import { processBackupJob } from "./backupProcessor.js";
import { commandHandlers } from "./commandHandlers.js";
import {
  handleMessageCompleted,
  handleMessageFailed,
  handleTelegramCompleted,
  handleTelegramFailed,
} from "./finalizationHelpers.js";
import { processMessageJob } from "./messageProcessor.js";
import { processTelegramJob } from "./telegramProcessor.js";
import { processWebhookJob } from "./webhookProcessor.js";
import {
  attachWorkerListeners,
  createCommandProcessor,
  telegramBackoffStrategy,
  WORKER_LOCK_OPTIONS,
  willJobRetry,
  withJobContext,
} from "./workerHelpers.js";

const logger = createLogger("worker-runtime");

function track(backgroundTasks, task) {
  const promise = Promise.resolve(task)
    .catch((error) => {
      logger.error({ err: error }, "Background worker event task failed");
    })
    .finally(() => {
      backgroundTasks.delete(promise);
    });
  backgroundTasks.add(promise);
}

export async function startWorkerRuntime() {
  const backgroundTasks = new Set();
  let commandWorker = null;
  let validationWorker = null;
  let messageWorker = null;
  let telegramWorker = null;
  let backupWorker = null;
  let webhookWorker = null;
  let lastMessageStartedAt = 0;
  let closing = false;

  // Before anything is queued: a campaign the worker is about to fan out has
  // to have its recipients where the fan-out looks for them.
  const { migrateEmbeddedRecipients } = await import(
    "../services/campaignRecipients.js"
  );
  await migrateEmbeddedRecipients().catch((error) => {
    logger.error(
      { err: error },
      "Could not migrate embedded campaign recipients",
    );
  });

  // Recover any queued/running campaigns whose counters or `done` transition
  // were interrupted by a prior worker crash between recipient & campaign writes.
  const { reconcileActiveCampaigns } = await import(
    "../services/campaignSync.js"
  );
  await reconcileActiveCampaigns().catch((error) => {
    logger.error({ err: error }, "Could not reconcile active campaigns");
  });

  await reconcileBullMessageJobs();
  const publisher = createRedisPubSub();
  setNotificationPublisher(publisher);

  const { initWhatsApp } = await import("../services/whatsapp.js");
  const eventToChannel = {
    session: CHANNELS.SESSION_UPDATE,
    sync: CHANNELS.SYNC_PROGRESS,
    qr: CHANNELS.QR_UPDATE,
  };
  const redisBroadcaster = {
    publish: (event, data) => {
      const channel = eventToChannel[event];
      if (!channel) return;
      publisher.publish(channel, JSON.stringify(data)).catch((error) => {
        logger.error({ err: error, channel }, "Worker event publish failed");
      });
    },
  };

  await initWhatsApp(redisBroadcaster);

  const { setTelegramUserBroadcaster, initTelegramUserClient } = await import(
    "../services/telegramUserClient.js"
  );
  setTelegramUserBroadcaster((data) => {
    publisher
      .publish(CHANNELS.TELEGRAM_USER_SESSION, JSON.stringify(data))
      .catch((error) => {
        logger.error(
          { err: error, channel: CHANNELS.TELEGRAM_USER_SESSION },
          "Telegram user session publish failed",
        );
      });
  });
  await initTelegramUserClient();

  const processCommand = createCommandProcessor(publisher, commandHandlers);

  commandWorker = new Worker(
    COMMAND_QUEUE_NAME,
    withJobContext(processCommand),
    {
      ...bullMqConnectionOptions(),
      ...WORKER_LOCK_OPTIONS.standard,
      autorun: false,
      concurrency: 1,
    },
  );
  validationWorker = new Worker(
    CONTACT_VALIDATION_QUEUE_NAME,
    withJobContext(processCommand),
    {
      ...bullMqConnectionOptions(),
      ...WORKER_LOCK_OPTIONS.longRunning,
      autorun: false,
      concurrency: 1,
    },
  );

  const onCommandFailed = (job, error) => {
    const willRetry = willJobRetry(job, error);
    logger.error(
      { err: error, jobId: job?.id, command: job?.name, willRetry },
      "Durable worker command failed",
    );
    if (job?.name === COMMANDS.VALIDATE_CONTACTS) {
      track(
        backgroundTasks,
        publisher.publish(
          CHANNELS.CONTACT_VALIDATION,
          JSON.stringify({
            event: "validation_error",
            jobId: job.id,
            data: { message: error.message, willRetry },
          }),
        ),
      );
    }
  };
  commandWorker.on("failed", onCommandFailed);
  validationWorker.on("failed", onCommandFailed);
  attachWorkerListeners(commandWorker, "commands");
  attachWorkerListeners(validationWorker, "contact-validation");
  track(backgroundTasks, commandWorker.run());
  track(backgroundTasks, validationWorker.run());

  messageWorker = new Worker(
    "messages",
    withJobContext(async (job) => {
      const { getSocket, isReadyForMessages } = await import(
        "../services/whatsapp.js"
      );
      if (!isReadyForMessages()) {
        await messageWorker.rateLimit(config.queue.disconnectedPauseMs);
        throw Worker.RateLimitError();
      }

      if (lastMessageStartedAt) {
        const jitter = Math.floor(
          Math.random() * (config.queue.messageIntervalJitterMs + 1),
        );
        const nextStart =
          lastMessageStartedAt + config.queue.messageMinIntervalMs + jitter;
        const waitMs = Math.max(0, nextStart - Date.now());
        if (waitMs) {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
      }

      if (!isReadyForMessages()) {
        await messageWorker.rateLimit(config.queue.disconnectedPauseMs);
        throw Worker.RateLimitError();
      }
      lastMessageStartedAt = Date.now();
      return processMessageJob(job, getSocket(), publisher);
    }),
    {
      ...bullMqConnectionOptions(),
      ...WORKER_LOCK_OPTIONS.standard,
      autorun: false,
      concurrency: 1,
      limiter: {
        max: config.queue.rateLimitMax,
        duration: config.queue.rateLimitDurationMs,
      },
    },
  );

  messageWorker.on("completed", (job, result) => {
    track(backgroundTasks, handleMessageCompleted(job, result, publisher));
  });
  messageWorker.on("failed", (job, error) => {
    track(
      backgroundTasks,
      handleMessageFailed(job, error, publisher).catch((stateError) => {
        logger.error(
          { err: stateError, jobId: job?.id },
          "Failed to mirror failed job state",
        );
      }),
    );
  });
  attachWorkerListeners(messageWorker, "messages");
  track(backgroundTasks, messageWorker.run());

  telegramWorker = new Worker(
    TELEGRAM_QUEUE_NAME,
    withJobContext((job) => processTelegramJob(job, publisher)),
    {
      ...bullMqConnectionOptions(),
      ...WORKER_LOCK_OPTIONS.standard,
      autorun: false,
      concurrency: config.telegramQueue.concurrency,
      settings: { backoffStrategy: telegramBackoffStrategy },
      limiter: {
        max: config.telegramQueue.rateLimitMax,
        duration: config.telegramQueue.rateLimitDurationMs,
      },
    },
  );

  telegramWorker.on("completed", (job, result) => {
    track(backgroundTasks, handleTelegramCompleted(job, result, publisher));
  });
  telegramWorker.on("failed", (job, error) => {
    track(
      backgroundTasks,
      handleTelegramFailed(job, error, publisher).catch((stateError) => {
        logger.error(
          { err: stateError, jobId: job?.id },
          "Failed to mirror failed Telegram job state",
        );
      }),
    );
  });
  attachWorkerListeners(telegramWorker, "telegram");
  track(backgroundTasks, telegramWorker.run());

  backupWorker = new Worker(
    BACKUP_QUEUE_NAME,
    withJobContext((job) => processBackupJob(job, publisher)),
    {
      ...bullMqConnectionOptions(),
      ...WORKER_LOCK_OPTIONS.longRunning,
      autorun: false,
      concurrency: config.backups.concurrency,
    },
  );
  backupWorker.on("failed", (job, error) => {
    logger.error(
      { err: error, jobId: job?.id, destinationId: job?.data?.destinationId },
      "Backup job failed",
    );
  });
  attachWorkerListeners(backupWorker, "backups");
  track(backgroundTasks, backupWorker.run());

  webhookWorker = new Worker(
    WEBHOOK_QUEUE_NAME,
    withJobContext(processWebhookJob),
    {
      ...bullMqConnectionOptions(),
      ...WORKER_LOCK_OPTIONS.standard,
      autorun: false,
      concurrency: 5,
    },
  );
  webhookWorker.on("failed", (job, error) => {
    const willRetry = willJobRetry(job, error);
    logger.warn(
      {
        err: error,
        deliveryId: job?.data?.deliveryId,
        event: job?.data?.event,
        willRetry,
      },
      "Webhook delivery failed",
    );
  });
  attachWorkerListeners(webhookWorker, "webhooks");
  track(backgroundTasks, webhookWorker.run());

  const { resyncAllSchedules } = await import("../services/backups.js");
  track(backgroundTasks, resyncAllSchedules());

  const heartbeat = startWorkerHeartbeat();

  logger.info("Worker runtime started");

  return {
    async close() {
      if (closing) return;
      closing = true;
      heartbeat.stop();
      await webhookWorker?.close();
      await backupWorker?.close();
      await telegramWorker?.close();
      await messageWorker?.close();
      await validationWorker?.close();
      await commandWorker?.close();
      await Promise.allSettled([...backgroundTasks]);
      const { getSocket } = await import("../services/whatsapp.js");
      getSocket()?.end?.();
      const { disconnectTelegramUserClient } = await import(
        "../services/telegramUserClient.js"
      );
      await disconnectTelegramUserClient();
      await publisher.quit();
      logger.info("Worker runtime stopped");
    },
  };
}
