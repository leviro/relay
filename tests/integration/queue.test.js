import { clearCollections, startMongo, startRedis } from "./harness.js";

/**
 * The queue, against a real Redis and a real BullMQ.
 *
 * The unit tests mock `bullmq` and prove the app calls it the way it means to.
 * They cannot prove BullMQ agrees, and three of the properties this app leans
 * on are BullMQ's, not this repository's:
 *
 *  - a deterministic `jobId` makes `addBulk` idempotent, so re-queueing a
 *    campaign does not send it twice;
 *  - `delay` really does hold a job back, so scheduling is not a polling loop;
 *  - `getJob` after a `remove` really is gone, which is what cancelling means.
 *
 * Redis is started here on a kernel-assigned port and the environment is
 * pointed at it *before* `config/redis.js` is imported — the connection is a
 * module-level singleton, so importing it first would bind the client to
 * localhost:6379 and every one of these would be testing nothing.
 */

let redis;
let mongo;
let queues;
let redisConnection;

beforeAll(async () => {
  redis = await startRedis();
  process.env.REDIS_HOST = "127.0.0.1";
  process.env.REDIS_PORT = String(redis.port);

  mongo = await startMongo();

  ({ redisConnection } = await import("../../src/config/redis.js"));
  // Under `NODE_ENV=test` the client is lazy and does not queue commands while
  // offline, so the first one would race the handshake.
  await redisConnection.connect();

  queues = await import("../../src/queues/messageQueue.js");
});

afterAll(async () => {
  await queues?.closeMessageQueue().catch(() => {});
  await redisConnection?.quit().catch(() => {});
  await mongo?.stop();
  await redis?.stop();
});

beforeEach(async () => {
  await clearCollections();
  await queues.messageQueue.obliterate({ force: true });
});

describe("a scheduled send is a delayed job, not a polling loop", () => {
  test("a future send is delayed and not waiting to run", async () => {
    const job = await queues.addTextJob({
      jobId: "job-1",
      jid: "201000000000@s.whatsapp.net",
      text: "hello",
      delayMs: 60_000,
    });

    expect(await job.getState()).toBe("delayed");
    await expect(queues.messageQueue.getWaitingCount()).resolves.toBe(0);
    await expect(queues.messageQueue.getDelayedCount()).resolves.toBe(1);
    // The delay is what the caller asked for, not rounded or dropped.
    expect(job.opts.delay).toBe(60_000);
  });

  test("a send with no delay is immediately waiting for a worker", async () => {
    const job = await queues.addTextJob({
      jobId: "job-2",
      jid: "201000000000@s.whatsapp.net",
      text: "now",
    });

    expect(await job.getState()).toBe("waiting");
  });

  test("the retry policy the app configured is the one BullMQ recorded", async () => {
    // Five attempts with exponential backoff is what makes "WhatsApp is not
    // connected" a survivable failure rather than a lost message.
    const job = await queues.addTextJob({
      jobId: "job-3",
      jid: "201000000000@s.whatsapp.net",
      text: "hello",
    });

    const stored = await queues.messageQueue.getJob("job-3");
    expect(stored.opts.attempts).toBeGreaterThanOrEqual(3);
    expect(stored.opts.backoff).toMatchObject({ type: "exponential" });
    expect(stored.id).toBe(job.id);
  });
});

describe("the job id is the shared identity", () => {
  test("the MongoDB job id is the BullMQ job id", async () => {
    // The dashboard, the API, the worker and the calendar all address a send
    // by the same string. A generated id would make three of them unable to
    // find it.
    await queues.addTextJob({
      jobId: "shared-identity",
      jid: "201000000000@s.whatsapp.net",
      text: "hello",
    });

    const found = await queues.messageQueue.getJob("shared-identity");
    expect(found).toBeTruthy();
    expect(found.data.text).toBe("hello");
  });

  test("adding the same id twice does not create a second job", async () => {
    await queues.addTextJob({
      jobId: "same-id",
      jid: "201000000000@s.whatsapp.net",
      text: "first",
    });
    await queues.addTextJob({
      jobId: "same-id",
      jid: "201000000000@s.whatsapp.net",
      text: "second",
    });

    await expect(queues.messageQueue.getJobCountByTypes()).resolves.toBe(1);
    // BullMQ keeps the first: an id that already exists is not overwritten.
    // Anything that means to *change* a queued job removes and re-adds it,
    // which is what `replaceStoredMessageJob` does.
    const job = await queues.messageQueue.getJob("same-id");
    expect(job.data.text).toBe("first");
  });

  test("cancelling removes the job outright", async () => {
    await queues.addTextJob({
      jobId: "to-cancel",
      jid: "201000000000@s.whatsapp.net",
      text: "hello",
      delayMs: 60_000,
    });

    await queues.removeStoredMessageJob("to-cancel");
    await expect(queues.messageQueue.getJob("to-cancel")).resolves.toBeFalsy();
  });

  test("removing a job that is not there is not an error", async () => {
    // Cancelling a send whose job BullMQ already ran, or that a flushed Redis
    // lost, is an ordinary situation and must not 500.
    await expect(
      queues.removeStoredMessageJob("never-existed"),
    ).resolves.not.toThrow();
  });
});

describe("a campaign fan-out", () => {
  /** @param {number} count */
  const recipients = (count) =>
    Array.from({ length: count }, (_, i) => ({
      index: i,
      jid: `20100000${String(i).padStart(4, "0")}@s.whatsapp.net`,
    }));

  test("every recipient becomes its own job, spaced apart", async () => {
    const campaignId = "aaaaaaaaaaaaaaaaaaaaaaaa";
    const list = recipients(25);
    // The delay array is built per position by `queueCampaign`, and is passed
    // in rather than derived here — the spacing is a campaign-level decision
    // (working hours, jitter) that the queue only records.
    await queues.addCampaignBatch(
      campaignId,
      list,
      { text: "hi" },
      list.map((r) => r.index * 1_500),
    );

    await expect(queues.messageQueue.getJobCountByTypes()).resolves.toBe(25);

    const first = await queues.messageQueue.getJob(`campaign-${campaignId}-0`);
    const last = await queues.messageQueue.getJob(`campaign-${campaignId}-24`);
    expect(first).toBeTruthy();
    expect(last).toBeTruthy();
    // The spacing is per position, so it survives the chunk boundaries
    // `queueCampaign` splits a large campaign on.
    expect(last.opts.delay - first.opts.delay).toBe(24 * 1_500);
  });

  test("re-queueing the same campaign is idempotent", async () => {
    // This is the whole reason the job id is `campaign-<id>-<index>` rather
    // than generated: a retried queueing must not double-send to everybody who
    // was already enqueued.
    const campaignId = "bbbbbbbbbbbbbbbbbbbbbbbb";
    const list = recipients(10);

    const delays = list.map(() => 0);
    await queues.addCampaignBatch(campaignId, list, { text: "hi" }, delays);
    await queues.addCampaignBatch(campaignId, list, { text: "hi" }, delays);

    await expect(queues.messageQueue.getJobCountByTypes()).resolves.toBe(10);
  });

  test("a campaign job carries the recipient's own personalized body", async () => {
    const campaignId = "cccccccccccccccccccccccc";
    // A personalized recipient carries its own `messageData`, which is spread
    // over the campaign-wide body. Getting the spread order wrong here sends
    // every recipient the template with the braces still in it.
    await queues.addCampaignBatch(
      campaignId,
      [
        {
          index: 0,
          jid: "1@s.whatsapp.net",
          messageData: { text: "Hi Sara" },
        },
        {
          index: 1,
          jid: "2@s.whatsapp.net",
          messageData: { text: "Hi Omar" },
        },
      ],
      { text: "Hi {{name}}" },
      [0, 0],
    );

    const zero = await queues.messageQueue.getJob(`campaign-${campaignId}-0`);
    const one = await queues.messageQueue.getJob(`campaign-${campaignId}-1`);
    expect(zero.data.text).toBe("Hi Sara");
    expect(one.data.text).toBe("Hi Omar");
  });
});

describe("what the worker will actually be handed", () => {
  test("a media job names its file and its type", async () => {
    await queues.addMediaJob({
      jobId: "media-1",
      jid: "201000000000@s.whatsapp.net",
      mediaPath: "/uploads/abc.png",
      type: "image",
      caption: "look",
    });

    const job = await queues.messageQueue.getJob("media-1");
    expect(job.name).toBe(queues.JobNames.SEND_MEDIA);
    expect(job.data).toMatchObject({
      mediaPath: "/uploads/abc.png",
      type: "image",
      caption: "look",
    });
  });

  test("an album job carries every path, in order", async () => {
    await queues.addAlbumJob({
      jobId: "album-1",
      jid: "201000000000@s.whatsapp.net",
      mediaPaths: ["/uploads/a.jpg", "/uploads/b.jpg"],
      caption: "trip",
    });

    const job = await queues.messageQueue.getJob("album-1");
    expect(job.name).toBe(queues.JobNames.SEND_ALBUM);
    expect(job.data.mediaPaths).toEqual(["/uploads/a.jpg", "/uploads/b.jpg"]);
  });
});
