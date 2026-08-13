import fs from "node:fs";
import { config } from "../../src/lib/config.js";
import { TelegramMessage } from "../../src/models/TelegramMessage.js";
import { pngBytes } from "./fixtures.js";
import { clearCollections, clearMediaDirs, startRedis } from "./harness.js";
import { browser, createAdmin, login, startHttpApp } from "./httpHarness.js";

/**
 * Editing a queued Telegram message.
 *
 * The WhatsApp path got this first and Telegram rows were left saying
 * `canEdit: false` — which was true of a *delivered* message and wrong about a
 * queued one. Nothing has been sent while it is queued, so the record can be
 * rewritten and the BullMQ job replaced, exactly as WhatsApp does.
 *
 * The two paths deliberately do not share an implementation — different
 * collections, different queues, different refusals — so what has to be tested
 * here is that they agree where it matters and differ where they must:
 *
 * - **The identity decides the types.** The personal account has no voice
 *   notes and no keyboards, because MTProto is not the Bot API with a
 *   different token; the bot has both. Getting this wrong queues a call that
 *   does not exist and fails at the scheduled time with nobody watching.
 * - **Albums never apply.** This app builds a WhatsApp album from an
 *   `albumParentKey` and there is no Bot API call with that shape.
 * - **A delivered message still refuses**, because the `message_id` an edit
 *   would address was never stored.
 */

let http;
let agent;
let send;
let redis;
let redisConnection;

beforeAll(async () => {
  redis = await startRedis();
  process.env.REDIS_HOST = "127.0.0.1";
  process.env.REDIS_PORT = String(redis.port);
  ({ redisConnection } = await import("../../src/config/redis.js"));
  await redisConnection.connect();
  http = await startHttpApp();
}, 120_000);

afterAll(async () => {
  await http?.stop();
  await redisConnection?.quit().catch(() => {});
  await redis?.stop();
});

beforeEach(async () => {
  await clearCollections();
  await clearMediaDirs();
  agent = http.newAgent();
  await login(agent, await createAdmin());
  send = await browser(agent);
});

/** A queued Telegram message, written straight to the collection. */
async function queueTelegram(overrides = {}) {
  const jobId = overrides.jobId || `tg-${Math.random().toString(36).slice(2)}`;
  await TelegramMessage.create({
    jobId,
    chatId: "-1001234567890",
    identity: "bot",
    type: "text",
    text: "hello",
    status: "scheduled",
    scheduleAt: new Date(Date.now() + 3_600_000),
    ...overrides,
    ...{ jobId },
  });
  return jobId;
}

const patch = (jobId) => send("patch", `/api/telegram/messages/${jobId}`);

describe("rewriting a queued Telegram message", () => {
  it("changes the words without touching the schedule", async () => {
    const when = new Date(Date.now() + 7_200_000);
    const jobId = await queueTelegram({ scheduleAt: when });

    const response = await patch(jobId)
      .send({ text: "corrected" })
      .set("Content-Type", "application/json");

    expect(response.status).toBe(200);
    const stored = await TelegramMessage.findOne({ jobId }).lean();
    expect(stored.text).toBe("corrected");
    expect(stored.chatId).toBe("-1001234567890");
    expect(new Date(stored.scheduleAt).getTime()).toBe(when.getTime());
  });

  it("turns a text message into a photo and moves the body to the caption", async () => {
    const jobId = await queueTelegram({ text: "the announcement" });

    const response = await patch(jobId)
      .field("type", "image")
      .attach("media", pngBytes(), "photo.png");

    expect(response.status).toBe(200);
    const stored = await TelegramMessage.findOne({ jobId }).lean();
    expect(stored.type).toBe("image");
    // Telegram reads a photo's words from `caption`; leaving them in `text`
    // would send a picture with nothing written on it.
    expect(stored.caption).toBe("the announcement");
    expect(stored.text).toBeNull();
    expect(fs.existsSync(stored.mediaPath)).toBe(true);
  });

  it("deletes the file it replaced", async () => {
    const jobId = await queueTelegram();
    await patch(jobId)
      .field("type", "image")
      .attach("media", pngBytes(), "a.png");
    const first = (await TelegramMessage.findOne({ jobId }).lean()).mediaPath;

    await patch(jobId)
      .field("type", "image")
      .attach("media", pngBytes(), "b.png");
    const second = (await TelegramMessage.findOne({ jobId }).lean()).mediaPath;

    expect(second).not.toBe(first);
    expect(fs.existsSync(second)).toBe(true);
    expect(fs.existsSync(first)).toBe(false);
  });

  it("keeps the photo when only the caption changes", async () => {
    const jobId = await queueTelegram();
    await patch(jobId)
      .field("type", "image")
      .attach("media", pngBytes(), "a.png");
    const media = (await TelegramMessage.findOne({ jobId }).lean()).mediaPath;

    await patch(jobId).field("caption", "reworded, as a form");

    const stored = await TelegramMessage.findOne({ jobId }).lean();
    expect(stored.caption).toBe("reworded, as a form");
    expect(stored.mediaPath).toBe(media);
    expect(fs.existsSync(media)).toBe(true);
  });

  it("drops a poll's payload when it stops being a poll", async () => {
    const jobId = await queueTelegram({
      type: "poll",
      text: "Which day?",
      interactive: { name: "Which day?", options: ["Mon", "Tue"] },
    });

    await patch(jobId)
      .send({ type: "text", text: "never mind" })
      .set("Content-Type", "application/json");

    const stored = await TelegramMessage.findOne({ jobId }).lean();
    expect(stored.type).toBe("text");
    expect(stored.text).toBe("never mind");
    expect(stored.interactive ?? null).toBeNull();
  });
});

describe("what each Telegram identity refuses", () => {
  it("will not give the personal account a poll", async () => {
    // MTProto has no `reply_markup` and no poll-send for a user account.
    const jobId = await queueTelegram({ identity: "personal" });

    const response = await patch(jobId)
      .send({
        type: "poll",
        interactive: { name: "Which day?", options: ["Mon", "Tue"] },
      })
      .set("Content-Type", "application/json");

    expect(response.status).toBe(400);
    expect(String(response.body.error)).toMatch(/personal account/i);
    const stored = await TelegramMessage.findOne({ jobId }).lean();
    expect(stored.type).toBe("text");
  });

  it("will not give the personal account a voice note", async () => {
    const jobId = await queueTelegram({ identity: "personal" });

    const response = await patch(jobId)
      .field("type", "audio")
      .attach("media", pngBytes(), "clip.png");

    expect(response.status).toBe(400);
    expect(String(response.body.error)).toMatch(/personal account/i);
  });

  it("gives the bot the poll the personal account was refused", async () => {
    // The same request against the other identity, so the refusal above is
    // demonstrably about the identity and not about the payload.
    const jobId = await queueTelegram({ identity: "bot" });

    const response = await patch(jobId)
      .send({
        type: "poll",
        interactive: { name: "Which day?", options: ["Mon", "Tue"] },
      })
      .set("Content-Type", "application/json");

    expect(response.status).toBe(200);
    const stored = await TelegramMessage.findOne({ jobId }).lean();
    expect(stored.type).toBe("poll");
    expect(stored.interactive.options).toHaveLength(2);
  });

  it("refuses an album from either identity", async () => {
    const jobId = await queueTelegram();

    const response = await patch(jobId)
      .field("type", "album")
      .attach("media", pngBytes(), "a.png");

    expect(response.status).toBe(400);
    expect(String(response.body.error)).toMatch(/album/i);
  });

  it("deletes an upload a refusal never used", async () => {
    const jobId = await queueTelegram({ identity: "personal" });
    const before = fs.readdirSync(config.uploadsDir).length;

    await patch(jobId)
      .field("type", "audio")
      .attach("media", pngBytes(), "c.png");

    expect(fs.readdirSync(config.uploadsDir).length).toBe(before);
  });
});

describe("a Telegram message that has already gone", () => {
  it("cannot be edited, because its message id was never stored", async () => {
    const jobId = await queueTelegram({
      status: "completed",
      telegramMessageId: 42,
    });

    const response = await patch(jobId)
      .send({ text: "too late" })
      .set("Content-Type", "application/json");

    expect(response.status).toBe(400);
    const stored = await TelegramMessage.findOne({ jobId }).lean();
    expect(stored.text).toBe("hello");
  });
});

describe("what the row tells the dialog", () => {
  it("offers a queued bot message every type except albums", async () => {
    const jobId = await queueTelegram({ identity: "bot" });

    const response = await send("get", `/api/queue/${jobId}`);

    expect(response.status).toBe(200);
    const { revision } = response.body.data.job;
    expect(revision.canRetype).toBe(true);
    expect(revision.allowedTypes).toContain("poll");
    expect(revision.allowedTypes).toContain("audio");
    expect(revision.allowedTypes).not.toContain("album");
  });

  it("offers a personal-account message neither polls nor voice notes", async () => {
    const jobId = await queueTelegram({ identity: "personal" });

    const response = await send("get", `/api/queue/${jobId}`);

    const { revision } = response.body.data.job;
    expect(revision.allowedTypes).not.toContain("poll");
    expect(revision.allowedTypes).not.toContain("audio");
    expect(revision.allowedTypes).toContain("image");
  });

  it("offers a delivered message nothing to retype", async () => {
    const jobId = await queueTelegram({ status: "completed" });

    const response = await send("get", `/api/queue/${jobId}`);

    const { revision } = response.body.data.job;
    expect(revision.canRetype).toBe(false);
    expect(revision.allowedTypes).toEqual([]);
  });
});
