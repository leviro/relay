import { jest } from "@jest/globals";

const workers = [];
const rateLimitError = new Error("bullmq-rate-limit");
const messageProcessor = jest.fn().mockResolvedValue({ ok: true });
let connected = false;

class MockWorker {
  static RateLimitError() {
    return rateLimitError;
  }

  constructor(name, processor, options) {
    this.name = name;
    this.processor = processor;
    this.options = options;
    this.handlers = new Map();
    this.rateLimit = jest.fn().mockResolvedValue(undefined);
    this.run = jest.fn().mockResolvedValue(undefined);
    this.close = jest.fn().mockResolvedValue(undefined);
    workers.push(this);
  }

  on(event, handler) {
    this.handlers.set(event, handler);
  }
}

const publisher = {
  publish: jest.fn().mockResolvedValue(1),
  quit: jest.fn().mockResolvedValue(undefined),
};

class MockQueue {
  constructor(name) {
    this.name = name;
  }
  on() {}
  add = jest.fn().mockResolvedValue({ id: "queued" });
  getJob = jest.fn().mockResolvedValue(null);
  close = jest.fn().mockResolvedValue(undefined);
}

class MockUnrecoverableError extends Error {
  constructor(message) {
    super(message);
    this.name = "UnrecoverableError";
  }
}

class MockDelayedError extends Error {
  constructor(message = "delayed") {
    super(message);
    this.name = "DelayedError";
  }
}

jest.unstable_mockModule("bullmq", () => ({
  Worker: MockWorker,
  Queue: MockQueue,
  UnrecoverableError: MockUnrecoverableError,
  DelayedError: MockDelayedError,
}));
jest.unstable_mockModule("../src/config/redis.js", () => ({
  bullMqConnectionOptions: () => ({
    connection: {},
    skipVersionCheck: true,
  }),
  createRedisPubSub: () => publisher,
  redisConnection: {},
}));
jest.unstable_mockModule("../src/lib/config.js", () => ({
  config: {
    queue: {
      disconnectedPauseMs: 15_000,
      rateLimitMax: 20,
      rateLimitDurationMs: 60_000,
      messageMinIntervalMs: 0,
      messageIntervalJitterMs: 0,
      maxRetries: 5,
      retryDelayMs: 5_000,
    },
    telegramQueue: {
      concurrency: 3,
      rateLimitMax: 20,
      rateLimitDurationMs: 60_000,
    },
    backups: { concurrency: 1 },
  },
}));
jest.unstable_mockModule("../src/queues/telegramQueue.js", () => ({
  TELEGRAM_QUEUE_NAME: "telegram",
  telegramQueue: new MockQueue("telegram"),
  addTelegramJob: jest.fn(),
  removeTelegramJob: jest.fn(),
  closeTelegramQueue: jest.fn(),
}));
jest.unstable_mockModule("../src/services/telegramMessages.js", () => ({
  markTelegramJobCompleted: jest.fn(),
  markTelegramJobFailed: jest.fn(),
}));
jest.unstable_mockModule("../src/workers/telegramProcessor.js", () => ({
  processTelegramJob: jest.fn().mockResolvedValue({ messageId: 1 }),
  retryDelayFor: jest.fn(() => null),
}));
jest.unstable_mockModule("../src/queues/backupQueue.js", () => ({
  BACKUP_QUEUE_NAME: "backups",
  backupQueue: new MockQueue("backups"),
  syncBackupSchedule: jest.fn(),
  removeBackupSchedule: jest.fn(),
  enqueueBackupNow: jest.fn(),
  nextRunTimes: jest.fn().mockResolvedValue({}),
  closeBackupQueue: jest.fn(),
}));
jest.unstable_mockModule("../src/workers/backupProcessor.js", () => ({
  processBackupJob: jest.fn().mockResolvedValue({ status: "success" }),
}));
jest.unstable_mockModule("../src/services/backups.js", () => ({
  resyncAllSchedules: jest.fn().mockResolvedValue(0),
}));
jest.unstable_mockModule("../src/services/campaignSync.js", () => ({
  reconcileActiveCampaigns: jest
    .fn()
    .mockResolvedValue({ checked: 0, finalized: 0 }),
  syncCampaignProgress: jest.fn().mockResolvedValue(null),
}));
jest.unstable_mockModule("../src/lib/commandAuth.js", () => ({
  verifySignedCommand: jest.fn(),
}));
jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));
jest.unstable_mockModule("../src/services/queue.js", () => ({
  reconcileBullMessageJobs: jest.fn().mockResolvedValue(undefined),
  markBullJobCompleted: jest.fn(),
  markBullJobFailed: jest.fn(),
}));
jest.unstable_mockModule(
  "../src/workers/contactValidationProcessor.js",
  () => ({
    processContactValidationJob: jest.fn(),
  }),
);
jest.unstable_mockModule("../src/workers/messageProcessor.js", () => ({
  processMessageJob: messageProcessor,
}));
jest.unstable_mockModule("../src/services/whatsapp.js", () => ({
  initWhatsApp: jest.fn().mockResolvedValue(undefined),
  getSocket: () => ({ user: { id: "me" }, end: jest.fn() }),
  isReadyForMessages: () => connected,
  deleteMessage: jest.fn(),
  deleteSession: jest.fn(),
  isOnWhatsApp: jest.fn(),
  refreshData: jest.fn(),
  startConnection: jest.fn(),
}));

const { startWorkerRuntime } = await import("../src/workers/runtime.js");

describe("BullMQ worker safety", () => {
  beforeEach(() => {
    connected = false;
    messageProcessor.mockClear();
  });

  test("isolates validation and never processes messages concurrently", async () => {
    const runtime = await startWorkerRuntime();
    const control = workers.find((worker) => worker.name === "worker-commands");
    const validation = workers.find(
      (worker) => worker.name === "worker-contact-validation",
    );
    const messages = workers.find((worker) => worker.name === "messages");

    expect(control.options).toMatchObject({
      autorun: false,
      concurrency: 1,
      skipVersionCheck: true,
    });
    expect(validation.options).toMatchObject({
      autorun: false,
      concurrency: 1,
      skipVersionCheck: true,
    });
    expect(messages.options).toMatchObject({
      autorun: false,
      concurrency: 1,
      skipVersionCheck: true,
      limiter: { max: 20, duration: 60_000 },
    });

    await expect(messages.processor({ id: "waiting" })).rejects.toBe(
      rateLimitError,
    );
    expect(messages.rateLimit).toHaveBeenCalledWith(15_000);
    expect(messageProcessor).not.toHaveBeenCalled();

    connected = true;
    await messages.processor({ id: "ready" });
    expect(messageProcessor).toHaveBeenCalledTimes(1);

    await runtime.close();
  });
});
