import { jest } from "@jest/globals";
import { clearCollections, startMongo, startRedis } from "./harness.js";

/**
 * A message, from `queue.add` to the bytes handed to WhatsApp.
 *
 * Everything in this path is the real thing except the socket: a real Redis, a
 * real BullMQ `Worker` polling it, the real `processMessageJob`, the real
 * `services/whatsapp.js`, and a real MongoDB recording the outcome. Only
 * Baileys itself is replaced, at the module boundary, with a socket that
 * records what it was asked to send.
 *
 * That boundary is deliberately as far out as it will go. Doubling
 * `services/whatsapp.js` — which is the easy thing to do, and what a unit test
 * has to do — would skip the connection check, the job-name-to-sender mapping,
 * the rich-text rendering and the status write-back, which is most of what the
 * processor is.
 */

const sent = [];
let sendShouldFail = null;

/** Baileys event handlers the service registered, so the test can drive them. */
const handlers = new Map();

const fakeSocket = {
  user: { id: "201000000000:1@s.whatsapp.net" },
  ev: {
    on: (event, handler) =>
      handlers.set(event, [...(handlers.get(event) ?? []), handler]),
    off: () => {},
    removeAllListeners: () => {},
  },
  sendMessage: jest.fn(async (jid, content, options) => {
    if (sendShouldFail) throw new Error(sendShouldFail);
    sent.push({ jid, content, options });
    return { key: { id: `WAMSG-${sent.length}`, remoteJid: jid } };
  }),
  relayMessage: jest.fn(async () => ({ key: { id: "RELAYED" } })),
  sendNode: jest.fn(async () => {}),
  end: jest.fn(),
  logout: jest.fn(async () => {}),
  ws: { close: jest.fn() },
};

jest.unstable_mockModule("baileys", () => ({
  default: jest.fn(() => fakeSocket),
  proto: { Message: { InteractiveMessage: { create: (v) => v } } },
  BufferJSON: {},
  initAuthCreds: jest.fn(() => ({})),
  DisconnectReason: { loggedOut: 401, restartRequired: 515 },
  delay: jest.fn(async () => {}),
  encodeNewsletterMessage: jest.fn(() => Buffer.alloc(0)),
  generateMessageIDV2: jest.fn(() => "MSGID"),
  generateWAMessage: jest.fn(async () => ({ key: { id: "G" }, message: {} })),
  generateWAMessageFromContent: jest.fn(() => ({
    key: { id: "G" },
    message: {},
  })),
  getUrlFromDirectPath: (p) => `https://mmg.whatsapp.net${p}`,
  isJidGroup: (jid) => String(jid).endsWith("@g.us"),
  isJidNewsletter: (jid) => String(jid).endsWith("@newsletter"),
  jidNormalizedUser: (jid) => String(jid).split(":")[0].replace(/:.*@/, "@"),
  makeCacheableSignalKeyStore: (keys) => keys,
  generateThumbnail: jest.fn(async () => ({ thumbnail: "T" })),
  getAudioDuration: jest.fn(async () => 1),
}));

jest.unstable_mockModule("baileys/lib/Socket/mex.js", () => ({
  executeWMexQuery: jest.fn(async () => []),
}));

// The version fetch is a request to web.whatsapp.com; no test makes one.
jest.unstable_mockModule("../../src/services/whatsapp/waVersion.js", () => ({
  resolveWaVersion: jest.fn(async () => [2, 3000, 1]),
}));

let redis;
let mongo;
let queues;
let redisConnection;
let worker;
let MessageQueueModel;
/** Awaits the fire-and-forget MongoDB write-backs the worker events start. */
let drainWriteBacks = async () => {};

beforeAll(async () => {
  redis = await startRedis();
  process.env.REDIS_HOST = "127.0.0.1";
  process.env.REDIS_PORT = String(redis.port);
  mongo = await startMongo();

  ({ redisConnection } = await import("../../src/config/redis.js"));
  await redisConnection.connect();

  queues = await import("../../src/queues/messageQueue.js");
  ({ MessageQueue: MessageQueueModel } = await import(
    "../../src/models/MessageQueue.js"
  ));

  // Bring the real connection lifecycle up against the fake socket, rather
  // than declaring `isConnected()` true: the processor's first act is to check
  // it, and a stubbed answer would skip the one branch that decides whether a
  // job runs or is retried later.
  const wa = await import("../../src/services/whatsapp.js");
  await wa.startConnection(true);
  for (const handler of handlers.get("connection.update") ?? []) {
    await handler({ connection: "open" });
  }
  if (!wa.isConnected()) {
    throw new Error("The fake socket did not come up — nothing else can pass");
  }

  const { processMessageJob } = await import(
    "../../src/workers/messageProcessor.js"
  );
  const { Worker } = await import("bullmq");
  const { bullMqConnectionOptions } = await import("../../src/config/redis.js");

  worker = new Worker(
    "messages",
    (job) => processMessageJob(job, fakeSocket, redisConnection),
    { ...bullMqConnectionOptions(), concurrency: 1 },
  );

  // The MongoDB write-back is not in the processor — it hangs off the worker's
  // `completed`/`failed` events in `workers/runtime.js`, which is what makes a
  // *retried* job land on `pending` rather than `failed`. Mirrored here, or
  // the record would be stuck on `processing` forever and the split between
  // the two would be invisible.
  const { markBullJobCompleted, markBullJobFailed } = await import(
    "../../src/services/queue.js"
  );
  const settled = [];
  worker.on("completed", (job, result) => {
    settled.push(markBullJobCompleted(job.id, result).catch(() => {}));
  });
  worker.on("failed", (job, error) => {
    const attempts = job?.attemptsMade || 1;
    const willRetry = attempts < (job?.opts?.attempts || 1);
    settled.push(
      markBullJobFailed(job.id, error, attempts, willRetry).catch(() => {}),
    );
  });
  // Those handlers are fire-and-forget, so `settle()` can return before the
  // write lands. Draining them is what makes the assertion deterministic
  // rather than a race that passes on a fast machine.
  drainWriteBacks = async () => {
    await Promise.all(settled.splice(0));
  };

  await worker.waitUntilReady();
});

afterAll(async () => {
  await worker?.close();
  await queues?.closeMessageQueue().catch(() => {});
  await redisConnection?.quit().catch(() => {});
  await mongo?.stop();
  await redis?.stop();
});

beforeEach(async () => {
  sent.length = 0;
  sendShouldFail = null;
  await clearCollections();
  await queues.messageQueue.obliterate({ force: true });
});

/**
 * Wait for a queued job to reach a terminal state.
 *
 * Polling rather than an event listener because the job may already have
 * finished by the time the listener is attached, and a missed event is a
 * hang rather than a failure.
 *
 * @param {string} jobId
 * @param {number} [timeoutMs]
 */
async function settle(jobId, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = await queues.messageQueue.getJob(jobId);
    if (!job) return "removed";
    const state = await job.getState();
    if (state === "completed" || state === "failed") return state;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Job ${jobId} did not settle within ${timeoutMs}ms`);
}

describe("a queued text message reaches WhatsApp", () => {
  test("the worker picks it up and the socket is handed the text", async () => {
    await queues.addTextJob({
      jobId: "e2e-text",
      jid: "201000000000@s.whatsapp.net",
      text: "hello there",
    });

    await expect(settle("e2e-text")).resolves.toBe("completed");
    expect(sent).toHaveLength(1);
    expect(sent[0].jid).toBe("201000000000@s.whatsapp.net");
    expect(sent[0].content.text).toBe("hello there");
  });

  test("canonical markdown is rendered into WhatsApp's own syntax on the way out", async () => {
    // Stored canonical, rendered per platform at send time — so the same draft
    // can go to WhatsApp or to Telegram. If this ever renders at compose time
    // instead, the stored text stops being portable and this is what notices.
    await queues.addTextJob({
      jobId: "e2e-rich",
      jid: "201000000000@s.whatsapp.net",
      text: "**bold** and __italic__ and ~~struck~~",
    });

    await expect(settle("e2e-rich")).resolves.toBe("completed");
    expect(sent[0].content.text).toBe("*bold* and _italic_ and ~struck~");
  });
});

describe("failure is recorded rather than swallowed", () => {
  test("a send that throws fails the job", async () => {
    sendShouldFail = "WhatsApp rejected the message";

    await queues.addTextJob({
      jobId: "e2e-fail",
      jid: "201000000000@s.whatsapp.net",
      text: "doomed",
    });

    await expect(settle("e2e-fail", 30_000)).resolves.toBe("failed");
    const job = await queues.messageQueue.getJob("e2e-fail");
    expect(job.failedReason).toMatch(/rejected/i);
  });

  test("the job is retried before it is given up on", async () => {
    // Five attempts with backoff is what makes a transient outage survivable.
    sendShouldFail = "temporary";

    await queues.addTextJob({
      jobId: "e2e-retry",
      jid: "201000000000@s.whatsapp.net",
      text: "doomed",
    });

    await settle("e2e-retry", 30_000);
    const job = await queues.messageQueue.getJob("e2e-retry");
    expect(job.attemptsMade).toBeGreaterThan(1);
  });
});

describe("the MongoDB record follows the job", () => {
  test("a stored record is marked sent, with the key WhatsApp returned", async () => {
    // That key is the only handle on a delivered message: editing and
    // recalling both address it. Losing it makes both impossible.
    await MessageQueueModel.create({
      jobId: "e2e-record",
      jid: "201000000000@s.whatsapp.net",
      type: "text",
      text: "hello",
      status: "pending",
    });

    await queues.addTextJob({
      jobId: "e2e-record",
      jid: "201000000000@s.whatsapp.net",
      text: "hello",
    });

    await expect(settle("e2e-record")).resolves.toBe("completed");
    await drainWriteBacks();

    const row = await MessageQueueModel.findOne({ jobId: "e2e-record" });
    expect(row.status).toBe("completed");
    expect(row.processedAt).toBeTruthy();
    // The key WhatsApp returned, stored as JSON. It is the only handle on a
    // delivered message — editing and recalling both address it — so losing it
    // makes both impossible with no error to notice.
    expect(JSON.parse(row.messageKey)).toMatchObject({
      id: expect.any(String),
    });
    expect(row.deliveredAt).toBeTruthy();
  });

  test("a crash-after-delivery replay skips re-sending when MongoDB already recorded delivery", async () => {
    await MessageQueueModel.create({
      jobId: "e2e-already-sent",
      jid: "201000000000@s.whatsapp.net",
      type: "text",
      text: "do not duplicate",
      status: "completed",
      deliveredAt: new Date(),
      processedAt: new Date(),
      messageKey: JSON.stringify({ id: "WAMSG-PREV" }),
    });

    await queues.addTextJob({
      jobId: "e2e-already-sent",
      jid: "201000000000@s.whatsapp.net",
      text: "do not duplicate",
    });

    await expect(settle("e2e-already-sent")).resolves.toBe("completed");
    await drainWriteBacks();
    expect(sent).toHaveLength(0);
  });
});
