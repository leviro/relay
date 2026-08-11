import { Worker } from "bullmq";
import { bullMqConnectionOptions, createRedisPubSub } from "../config/redis.js";
import {
  CHANNELS,
  COMMAND_QUEUE_NAME,
  COMMANDS,
  CONTACT_VALIDATION_QUEUE_NAME,
} from "../events/channels.js";
import { NOTIFICATION_TYPES } from "../events/notificationEvents.js";
import { WEBHOOK_EVENTS, WEBHOOK_QUEUE_NAME } from "../events/webhookEvents.js";
import { verifySignedCommand } from "../lib/commandAuth.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { BACKUP_QUEUE_NAME } from "../queues/backupQueue.js";
import { TELEGRAM_QUEUE_NAME } from "../queues/telegramQueue.js";
import { startWorkerHeartbeat } from "../services/health.js";
import { notify, setNotificationPublisher } from "../services/notifications.js";
import {
  markBullJobCompleted,
  markBullJobFailed,
  reconcileBullMessageJobs,
} from "../services/queue.js";
import {
  markTelegramJobCompleted,
  markTelegramJobFailed,
} from "../services/telegramMessages.js";
import { emitWebhookEvent } from "../services/webhooks.js";
import { processBackupJob } from "./backupProcessor.js";
import { processContactValidationJob } from "./contactValidationProcessor.js";
import { processMessageJob } from "./messageProcessor.js";
import { processTelegramJob } from "./telegramProcessor.js";
import { processWebhookJob } from "./webhookProcessor.js";

const logger = createLogger("worker-runtime");
const DURABLE_COMMAND_MAX_AGE_MS = 30 * 60 * 1000;
const VALIDATION_COMMAND_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * A BullMQ worker's `error` event carries connection-level problems — Redis
 * dropped, auth rejected, a Lua script failing — as opposed to `failed`, which
 * is one job throwing. A worker with no `error` listener emits an unhandled
 * `error` event, which on an EventEmitter is a process-level throw: the worker
 * dies and the queue silently stops draining.
 *
 * @param {import("bullmq").Worker} worker
 * @param {string} queue
 */
function attachErrorLogger(worker, queue) {
  worker.on("error", (err) => {
    logger.error({ err, queue }, "Worker connection error");
  });
}

/**
 * Not every job on the `messages` queue is backed by a MessageQueue row.
 * `campaign-batch` writes its own progress into the Campaign document, and the
 * edit/revoke fan-out writes per-recipient timestamps — for those, mirroring
 * completion into MessageQueue would look up a jobId that does not exist and
 * publish a queue event for a row the Queue page never showed.
 *
 * @param {string|undefined} jobName
 */
function mirrorsToMessageQueue(jobName) {
  return !["campaign-batch", "edit-message", "revoke-message"].includes(
    jobName,
  );
}

/**
 * A recipient a person can read. A JID is the wrong thing to put in a popup:
 * the phone number is the part an operator recognises.
 *
 * @param {string|undefined} jid
 */
function recipientLabel(jid) {
  if (!jid) return "the recipient";
  const local = String(jid).split("@")[0];
  return jid.endsWith("@s.whatsapp.net") ? `+${local}` : local;
}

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
  const acceptedCommandNonces = new Map();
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

  await reconcileBullMessageJobs();
  const publisher = createRedisPubSub();
  // Most notifications originate here — a send finishing, a campaign ending,
  // the socket dropping — so the worker's own client is what carries them to
  // the API's Socket.IO bridge.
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
  setTelegramUserBroadcaster((data) =>
    publisher.publish(CHANNELS.TELEGRAM_USER_SESSION, JSON.stringify(data)),
  );
  await initTelegramUserClient();

  const processCommand = async (job) => {
    const { command, payload } = job.data || {};
    const commandMaxAge =
      command === COMMANDS.VALIDATE_CONTACTS
        ? VALIDATION_COMMAND_MAX_AGE_MS
        : DURABLE_COMMAND_MAX_AGE_MS;
    const verified = verifySignedCommand(
      payload,
      command,
      Date.now(),
      commandMaxAge,
    );
    if (!verified || !Object.values(COMMANDS).includes(command)) {
      logger.warn(
        { command, jobId: job.id },
        "Rejected invalid or stale worker command",
      );
      return { rejected: true };
    }

    const now = Date.now();
    for (const [nonce, entry] of acceptedCommandNonces) {
      if (entry.expiresAt <= now) acceptedCommandNonces.delete(nonce);
    }
    const accepted = acceptedCommandNonces.get(verified.nonce);
    if (accepted && accepted.jobId !== job.id) {
      logger.warn(
        { command, jobId: job.id },
        "Rejected replayed worker command",
      );
      return { rejected: true };
    }
    acceptedCommandNonces.set(verified.nonce, {
      jobId: job.id,
      expiresAt: verified.timestamp + commandMaxAge,
    });

    const {
      deleteMessage,
      deleteSession,
      editMessage,
      isOnWhatsApp,
      reconnect,
      refreshData,
      startConnection,
    } = await import("../services/whatsapp.js");
    switch (command) {
      case COMMANDS.CONNECT:
        logger.info("Processing durable CONNECT command");
        await startConnection(true);
        break;
      case COMMANDS.RECONNECT:
        logger.info("Processing durable RECONNECT command");
        await reconnect();
        break;
      case COMMANDS.LOGOUT:
        logger.info("Processing durable LOGOUT command");
        await deleteSession();
        break;
      case COMMANDS.REFRESH:
        logger.info("Processing durable REFRESH command");
        await refreshData();
        break;
      case COMMANDS.TELEGRAM_SYNC: {
        logger.info("Processing durable Telegram sync command");
        const { getActiveToken } = await import("../services/telegramApi.js");
        const token = await getActiveToken();
        if (!token) throw new Error("Telegram is not connected");
        const { syncFromUpdates } = await import(
          "../services/telegramDirectory.js"
        );
        const summary = await syncFromUpdates(token);
        await publisher.publish(
          CHANNELS.TELEGRAM_SYNC,
          JSON.stringify({ ...summary, syncedAt: new Date().toISOString() }),
        );
        return summary;
      }
      case COMMANDS.VALIDATE_CONTACTS: {
        const contactIds = verified.data?.contactIds;
        if (
          !Array.isArray(contactIds) ||
          contactIds.length === 0 ||
          contactIds.length > 1000 ||
          contactIds.some((id) => typeof id !== "string")
        ) {
          throw new Error("Invalid contact validation request");
        }
        logger.info(
          { count: contactIds.length },
          "Processing durable contact validation command",
        );
        return processContactValidationJob(job, contactIds, publisher);
      }
      case COMMANDS.CHECK_JID: {
        const jid = verified.data?.jid;
        if (typeof jid !== "string" || !jid) {
          throw new Error("Invalid JID check request");
        }
        return { exists: await isOnWhatsApp(jid) };
      }
      case COMMANDS.DELETE_MESSAGE: {
        const { jid, messageKey } = verified.data || {};
        if (typeof jid !== "string" || !messageKey?.id) {
          throw new Error("Invalid message deletion request");
        }
        await deleteMessage(jid, messageKey);
        return { deleted: true };
      }
      case COMMANDS.EDIT_MESSAGE: {
        const { jid, messageKey, text } = verified.data || {};
        if (typeof jid !== "string" || !messageKey?.id || !text) {
          throw new Error("Invalid message edit request");
        }
        await editMessage(jid, messageKey, text);
        return { edited: true };
      }
      case COMMANDS.FETCH_PROFILE: {
        const { platform, peerId } = verified.data || {};
        if (typeof platform !== "string" || typeof peerId !== "string") {
          throw new Error("Invalid profile request");
        }
        const { fetchAndStoreProfile } = await import(
          "../services/recipientProfile.js"
        );
        return fetchAndStoreProfile({ platform, peerId });
      }
      case COMMANDS.TELEGRAM_USER_START_LOGIN: {
        const { phoneNumber } = verified.data || {};
        const { startLogin } = await import(
          "../services/telegramUserClient.js"
        );
        return startLogin(phoneNumber);
      }
      case COMMANDS.TELEGRAM_USER_SUBMIT_CODE: {
        const { code } = verified.data || {};
        const { submitCode } = await import(
          "../services/telegramUserClient.js"
        );
        return submitCode(code);
      }
      case COMMANDS.TELEGRAM_USER_SUBMIT_PASSWORD: {
        const { password } = verified.data || {};
        const { submitPassword } = await import(
          "../services/telegramUserClient.js"
        );
        return submitPassword(password);
      }
      case COMMANDS.TELEGRAM_USER_LOGOUT: {
        const { logout } = await import("../services/telegramUserClient.js");
        return logout();
      }
      case COMMANDS.TELEGRAM_USER_STATUS: {
        const { getStatus } = await import("../services/telegramUserClient.js");
        return getStatus();
      }
      case COMMANDS.TELEGRAM_USER_SYNC_DIALOGS: {
        const { syncDialogs } = await import(
          "../services/telegramUserClient.js"
        );
        return syncDialogs();
      }
      case COMMANDS.TELEGRAM_USER_SEND: {
        const { chatId, text, mediaPath } = verified.data || {};
        if (typeof chatId !== "string" || !chatId) {
          throw new Error("A Telegram chat is required");
        }
        const { sendUserMessage } = await import(
          "../services/telegramUserClient.js"
        );
        return sendUserMessage({ chatId, text, mediaPath });
      }
    }
    return { command, completedAt: new Date().toISOString() };
  };

  commandWorker = new Worker(COMMAND_QUEUE_NAME, processCommand, {
    ...bullMqConnectionOptions(),
    autorun: false,
    concurrency: 1,
  });
  validationWorker = new Worker(CONTACT_VALIDATION_QUEUE_NAME, processCommand, {
    ...bullMqConnectionOptions(),
    autorun: false,
    concurrency: 1,
  });

  const onCommandFailed = (job, error) => {
    const attempts = job?.attemptsMade || 1;
    const maxAttempts = job?.opts?.attempts || 1;
    const willRetry = attempts < maxAttempts;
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
  attachErrorLogger(commandWorker, "commands");
  attachErrorLogger(validationWorker, "contact-validation");
  track(backgroundTasks, commandWorker.run());
  track(backgroundTasks, validationWorker.run());

  messageWorker = new Worker(
    "messages",
    async (job) => {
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
    },
    {
      ...bullMqConnectionOptions(),
      autorun: false,
      concurrency: 1,
      limiter: {
        max: config.queue.rateLimitMax,
        duration: config.queue.rateLimitDurationMs,
      },
    },
  );

  messageWorker.on("completed", (job, result) => {
    track(
      backgroundTasks,
      (async () => {
        if (mirrorsToMessageQueue(job.name)) {
          try {
            await markBullJobCompleted(job.id, result);
          } catch (error) {
            logger.error(
              { err: error, jobId: job.id },
              "Failed to finalize completed job state",
            );
          }
        }

        logger.info({ jobId: job.id, name: job.name }, "Job completed");
        if (mirrorsToMessageQueue(job.name)) {
          await publisher.publish(
            CHANNELS.JOB_COMPLETED,
            JSON.stringify({
              bullmqJobId: job.id,
              jobName: job.name,
              jid: job.data?.jid,
              source: job.data?.source || "dashboard",
            }),
          );
          await emitWebhookEvent(WEBHOOK_EVENTS.MESSAGE_SENT, {
            jobId: job.data?.mongoJobId || job.id,
            jid: job.data?.jid || null,
            type: job.data?.type || "text",
            // The key is what a caller needs to correlate this with the
            // `message.delivered` and `message.read` events that follow.
            messageId: result?.key?.id || null,
            source: job.data?.source || "dashboard",
          });
          // Campaign sends are deliberately silent here: a 5,000-recipient
          // run would raise 5,000 notifications, and campaign.started /
          // campaign.completed already tell that story.
          if (!job.data?.campaignId) {
            void notify({
              type: NOTIFICATION_TYPES.MESSAGE_SENT,
              title: "Message sent",
              body: `Delivered to ${recipientLabel(job.data?.jid)}.`,
              link: "/queue",
            });
          }
        }
      })(),
    );
  });

  messageWorker.on("failed", (job, error) => {
    track(
      backgroundTasks,
      (async () => {
        const attempts = job?.attemptsMade || 1;
        const maxAttempts = job?.opts?.attempts || 1;
        const willRetry = attempts < maxAttempts;
        if (job && mirrorsToMessageQueue(job.name)) {
          await markBullJobFailed(job.id, error, attempts, willRetry);
        }
        logger.error(
          { jobId: job?.id, name: job?.name, err: error, willRetry },
          "Job failed",
        );
        await publisher.publish(
          CHANNELS.JOB_FAILED,
          JSON.stringify({
            bullmqJobId: job?.id,
            jobName: job?.name,
            error: error.message,
            jid: job?.data?.jid,
            campaignId: job?.data?.campaignId,
            willRetry,
          }),
        );
        // Only the final failure is reported. A subscriber woken by every
        // intermediate retry would page someone for a message that then
        // delivered on attempt three.
        if (!willRetry) {
          await emitWebhookEvent(WEBHOOK_EVENTS.MESSAGE_FAILED, {
            jobId: job?.data?.mongoJobId || job?.id,
            jid: job?.data?.jid || null,
            type: job?.data?.type || "text",
            campaignId: job?.data?.campaignId || null,
            error: error.message,
            attempts,
          });
          // Failures do notify per recipient even inside a campaign: unlike a
          // success, each one is something the operator may have to act on.
          void notify({
            type: NOTIFICATION_TYPES.MESSAGE_FAILED,
            title: "Message failed",
            body: `${recipientLabel(job?.data?.jid)}: ${error.message}`,
            link: "/queue?status=failed",
          });
        }
      })().catch((stateError) => {
        logger.error(
          { err: stateError, jobId: job?.id },
          "Failed to mirror failed job state",
        );
      }),
    );
  });
  attachErrorLogger(messageWorker, "messages");
  track(backgroundTasks, messageWorker.run());

  // Telegram runs on its own worker and its own queue. The message worker is
  // throttled for WhatsApp ban-safety and stalls whenever the Baileys socket is
  // down; Telegram has neither constraint and must not wait behind it.
  telegramWorker = new Worker(
    TELEGRAM_QUEUE_NAME,
    (job) => processTelegramJob(job, publisher),
    {
      ...bullMqConnectionOptions(),
      autorun: false,
      concurrency: config.telegramQueue.concurrency,
      limiter: {
        max: config.telegramQueue.rateLimitMax,
        duration: config.telegramQueue.rateLimitDurationMs,
      },
    },
  );

  telegramWorker.on("completed", (job, result) => {
    track(
      backgroundTasks,
      (async () => {
        // Campaign jobs have no TelegramMessage doc backing them — they wrote
        // their own status to the Campaign doc inside the processor already.
        if (job.name !== "campaign-batch") {
          await markTelegramJobCompleted(
            job.data?.mongoJobId || job.id,
            result,
          );
        }
        logger.info(
          { jobId: job.id, name: job.name },
          "Telegram job completed",
        );
      })(),
    );
  });

  telegramWorker.on("failed", (job, error) => {
    track(
      backgroundTasks,
      (async () => {
        const attempts = job?.attemptsMade || 1;
        const maxAttempts = job?.opts?.attempts || 1;
        const willRetry = attempts < maxAttempts;
        if (job && job.name !== "campaign-batch") {
          await markTelegramJobFailed(
            job?.data?.mongoJobId || job?.id,
            error,
            attempts,
            willRetry,
          );
        }
        logger.error(
          { jobId: job?.id, name: job?.name, err: error, willRetry },
          "Telegram job failed",
        );
        if (job?.name !== "campaign-batch") {
          await publisher.publish(
            CHANNELS.TELEGRAM_JOB_FAILED,
            JSON.stringify({
              jobId: job?.data?.mongoJobId || job?.id,
              chatId: job?.data?.chatId,
              error: error.message,
              willRetry,
            }),
          );
        }
      })().catch((stateError) => {
        logger.error(
          { err: stateError, jobId: job?.id },
          "Failed to mirror failed Telegram job state",
        );
      }),
    );
  });
  attachErrorLogger(telegramWorker, "telegram");
  track(backgroundTasks, telegramWorker.run());

  // Backups get their own worker for the same reason Telegram does: the
  // message worker is throttled for WhatsApp ban-safety and stalls whenever the
  // Baileys socket is down, and a nightly archive must do neither.
  backupWorker = new Worker(
    BACKUP_QUEUE_NAME,
    (job) => processBackupJob(job, publisher),
    {
      ...bullMqConnectionOptions(),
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
  attachErrorLogger(backupWorker, "backups");
  track(backgroundTasks, backupWorker.run());

  // Webhooks get their own worker too. A delivery is a request to a stranger's
  // server that may take ten seconds to answer; running those on the message
  // worker would mean one slow receiver throttling WhatsApp sends. Concurrency
  // is higher than the send queues' 1 because there is nothing to rate-limit —
  // the receivers are unrelated to each other.
  webhookWorker = new Worker(WEBHOOK_QUEUE_NAME, processWebhookJob, {
    ...bullMqConnectionOptions(),
    autorun: false,
    concurrency: 5,
  });
  webhookWorker.on("failed", (job, error) => {
    const attempts = job?.attemptsMade || 1;
    const willRetry = attempts < (job?.opts?.attempts || 1);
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
  attachErrorLogger(webhookWorker, "webhooks");
  track(backgroundTasks, webhookWorker.run());

  // Job schedulers live in Redis. A Redis that was flushed or replaced loses
  // them silently, and a backup that stops firing is the failure nobody
  // notices — so MongoDB is re-read as the source of truth on every start.
  const { resyncAllSchedules } = await import("../services/backups.js");
  track(backgroundTasks, resyncAllSchedules());

  // Announced from here, after every worker is running, so the heartbeat means
  // "the queues are being drained" rather than "a process started".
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
