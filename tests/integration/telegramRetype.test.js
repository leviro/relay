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
/**
 * Imported inside `beforeAll`, not at the top of the file.
 *
 * `src/queues/telegramQueue.js` builds its `Queue` at import time, so a static
 * import binds it to whatever `REDIS_PORT` said before this suite set one —
 * which is a different server, and every call then fails with "Connection is
 * closed".
 */
let queues;

beforeAll(async () => {
  redis = await startRedis();
  process.env.REDIS_HOST = "127.0.0.1";
  process.env.REDIS_PORT = String(redis.port);
  ({ redisConnection } = await import("../../src/config/redis.js"));
  await redisConnection.connect();
  queues = await import("../../src/queues/telegramQueue.js");
  http = await startHttpApp();
}, 120_000);

afterAll(async () => {
  await http?.stop();
  await queues?.closeTelegramQueue?.().catch(() => {});
  await redisConnection?.quit().catch(() => {});
  await redis?.stop();
});

beforeEach(async () => {
  await clearCollections();
  await queues.telegramQueue.obliterate({ force: true });
  await clearMediaDirs();
  agent = http.newAgent();
  await login(agent, await createAdmin());
  send = await browser(agent);
});

/**
 * A queued Telegram message — **on the queue as well as in the collection**.
 *
 * Writing only the document would make every assertion below pass against a
 * broken implementation: the point of the feature is that the BullMQ job is
 * replaced so the *new* content is what gets sent, and a record-only fixture
 * cannot see that. `addTelegramJob` also gives `removeTelegramJob` something
 * real to remove, which is the path that refuses while a job is active.
 */
async function queueTelegram(overrides = {}) {
  const jobId = overrides.jobId || `tg-${Math.random().toString(36).slice(2)}`;
  const doc = await TelegramMessage.create({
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
  await queues.addTelegramJob(doc.toObject());
  return jobId;
}

/** What the worker would actually pick up for this message. */
async function queuedJobData(jobId) {
  const job = await queues.telegramQueue.getJob(String(jobId));
  return job?.data ?? null;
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

/**
 * The half a record-only fixture cannot see.
 *
 * Rewriting the MongoDB document is not the feature — replacing the BullMQ
 * job is, because that is what the worker reads at the scheduled time. A test
 * that asserts only the document passes against an implementation that forgets
 * to re-queue, or re-queues the old content, and the operator finds out when
 * the recipient gets the message they thought they had corrected.
 */
describe("what the worker will actually send", () => {
  it("carries the rewritten text", async () => {
    const jobId = await queueTelegram({ text: "before" });

    await patch(jobId)
      .send({ text: "after" })
      .set("Content-Type", "application/json");

    expect((await queuedJobData(jobId)).text).toBe("after");
  });

  it("carries the new type, the caption and the file", async () => {
    const jobId = await queueTelegram({ text: "the announcement" });

    await patch(jobId)
      .field("type", "image")
      .attach("media", pngBytes(), "photo.png");

    const data = await queuedJobData(jobId);
    expect(data.type).toBe("image");
    expect(data.caption).toBe("the announcement");
    expect(data.text).toBeNull();
    expect(data.mediaPath).toBeTruthy();
  });

  it("carries the poll payload, not just its rendering", async () => {
    const jobId = await queueTelegram();

    await patch(jobId)
      .send({
        type: "poll",
        interactive: { name: "Which day?", options: ["Mon", "Tue"] },
      })
      .set("Content-Type", "application/json");

    const data = await queuedJobData(jobId);
    expect(data.type).toBe("poll");
    expect(data.interactive.options).toEqual(["Mon", "Tue"]);
  });

  it("leaves no job behind when the edit is refused", async () => {
    // The refusal happens before anything is written, so the original job is
    // still there and still carries the original content.
    const jobId = await queueTelegram({
      identity: "personal",
      text: "keep me",
    });

    await patch(jobId)
      .send({
        type: "poll",
        interactive: { name: "Which day?", options: ["Mon", "Tue"] },
      })
      .set("Content-Type", "application/json");

    const data = await queuedJobData(jobId);
    expect(data.type).toBe("text");
    expect(data.text).toBe("keep me");
  });
});

describe("payloads Telegram itself refuses", () => {
  it("will not accept quick replies mixed with a link button", async () => {
    // One `reply_markup` per message, so the two cannot be combined. The
    // WhatsApp normalizer accepts the mix, which is why the Telegram-specific
    // check has to run too — otherwise the job is queued, burns its five
    // retries at the scheduled time, and fails with nobody watching.
    const jobId = await queueTelegram();

    const response = await patch(jobId)
      .send({
        type: "buttons",
        interactive: {
          buttons: [
            { type: "reply", text: "Yes" },
            { type: "url", text: "Site", url: "https://example.com" },
          ],
        },
      })
      .set("Content-Type", "application/json");

    expect(response.status).toBe(400);
    const stored = await TelegramMessage.findOne({ jobId }).lean();
    expect(stored.type).toBe("text");
  });
});

describe("what the row tells a delivered message's menu", () => {
  it("gives a reason rather than silently omitting Edit", async () => {
    const jobId = await queueTelegram({ status: "completed" });

    const response = await send("get", `/api/queue/${jobId}`);

    // "type", not "window": this never becomes possible, however recently it
    // was sent, because the message id an edit would address was never stored.
    expect(response.body.data.job.revision.editBlockedReason).toBe("type");
  });

  it("carries the interactive payload so the builder is not blank", async () => {
    // Reporting `editKind: "interactive"` without the payload gave the
    // operator an empty builder and a Save that refused — on a message they
    // may only have wanted to reschedule.
    const jobId = await queueTelegram({
      type: "poll",
      text: "Which day?",
      interactive: { name: "Which day?", options: ["Mon", "Tue"] },
    });

    const response = await send("get", `/api/queue/${jobId}`);

    const job = response.body.data.job;
    expect(job.revision.editKind).toBe("interactive");
    expect(job.interactive.options).toEqual(["Mon", "Tue"]);
  });
});

/**
 * The three a review confirmed against the real stack, each of which answered
 * 200 while doing the wrong thing.
 */
describe("what a second review caught", () => {
  it("drops the file when the message stops carrying one", async () => {
    // Falling back to the stored path on every retype left a text message
    // holding a mediaPath: `hasMedia` reported true, the media route served
    // the orphan, and a retype back to image re-sent a file nobody chose.
    const jobId = await queueTelegram();
    await patch(jobId)
      .field("type", "image")
      .attach("media", pngBytes(), "a.png");

    await patch(jobId)
      .send({ type: "text", text: "plain now" })
      .set("Content-Type", "application/json");

    const stored = await TelegramMessage.findOne({ jobId }).lean();
    expect(stored.type).toBe("text");
    expect(stored.mediaPath).toBeNull();
    expect((await queuedJobData(jobId)).mediaPath).toBeNull();
  });

  it("refuses to re-attach a file the operator never chose", async () => {
    const jobId = await queueTelegram();
    await patch(jobId)
      .field("type", "image")
      .attach("media", pngBytes(), "a.png");
    await patch(jobId)
      .send({ type: "text", text: "plain now" })
      .set("Content-Type", "application/json");

    const response = await patch(jobId)
      .send({ type: "image" })
      .set("Content-Type", "application/json");

    // There is no file any more, so an image needs one.
    expect(response.status).toBe(400);
    expect(String(response.body.error)).toMatch(/file/i);
  });

  it("stores the words whichever field carried them", async () => {
    // `PATCH {text}` on a photo used to answer 200 "Message updated" having
    // kept the old caption — the endpoint reported success and discarded the
    // edit, and the WhatsApp twin stored it for the identical request.
    const jobId = await queueTelegram();
    await patch(jobId)
      .field("type", "image")
      .field("caption", "original caption")
      .attach("media", pngBytes(), "a.png");

    await patch(jobId)
      .send({ text: "the operator's new words" })
      .set("Content-Type", "application/json");

    const stored = await TelegramMessage.findOne({ jobId }).lean();
    expect(stored.caption).toBe("the operator's new words");
  });

  it("gives a cancelled message no reason rather than a false one", async () => {
    // "type" claims *this kind of message* can never be edited. On a
    // cancelled text message that is simply untrue — the obstacle is the
    // status — and the menu rendered "This message type can't be edited".
    const jobId = await queueTelegram({ status: "cancelled" });

    const response = await send("get", `/api/queue/${jobId}`);

    expect(response.body.data.job.revision.editBlockedReason).toBeNull();
    expect(response.body.data.job.revision.canEdit).toBe(false);
  });

  it("still explains a delivered message, where the reason is real", async () => {
    const jobId = await queueTelegram({ status: "completed" });

    const response = await send("get", `/api/queue/${jobId}`);

    expect(response.body.data.job.revision.editBlockedReason).toBe("type");
  });
});
