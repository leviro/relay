import fs from "node:fs";
import { config } from "../../src/lib/config.js";
import { MessageQueue } from "../../src/models/MessageQueue.js";
import { pngBytes } from "./fixtures.js";
import { clearCollections, clearMediaDirs, startRedis } from "./harness.js";
import { browser, createAdmin, login, startHttpApp } from "./httpHarness.js";

/**
 * Changing what a scheduled message *is*, not only what it says.
 *
 * An operator who scheduled a photo and then wanted a video had to cancel the
 * send and rebuild it from the compose page — losing the recipient, the time
 * and the recurrence, none of which they wanted to change. Nothing has been
 * sent while a message is queued, so the record can be rewritten and the
 * BullMQ job replaced exactly as a text edit already does.
 *
 * What makes this worth an integration test rather than a unit one is that
 * three things have to line up and only the real stack has all three: multer
 * writes the upload to disk, the service rewrites the record, and the files
 * the edit replaced have to be deleted afterwards. A refusal has to delete the
 * *new* file instead — every rejection below has already written bytes, and a
 * validation error that leaves them behind is invisible until a disk fills.
 *
 * The destination rules are the other half. They are re-applied server-side on
 * every request because the dialog is not evidence: a `document` retyped onto
 * a channel is a send WhatsApp refuses hours later, at the scheduled time,
 * with the operator nowhere near the screen.
 */

let http;
let agent;
let send;
let redis;
let redisConnection;

beforeAll(async () => {
  // A real Redis, because a queued edit is not finished when MongoDB is
  // written: `replaceStoredMessageJob` swaps the BullMQ job so the *new*
  // content is what gets sent, and a double for that would not be able to
  // fail. Started before the app, whose route modules open the queues at
  // import time.
  redis = await startRedis();
  process.env.REDIS_HOST = "127.0.0.1";
  process.env.REDIS_PORT = String(redis.port);
  ({ redisConnection } = await import("../../src/config/redis.js"));
  // Lazy under `NODE_ENV=test`, so the first command would race the handshake.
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

/** A queued WhatsApp job, written straight to the collection. */
async function queueJob(overrides = {}) {
  const jobId = overrides.jobId || `job-${Math.random().toString(36).slice(2)}`;
  await MessageQueue.create({
    jobId,
    jid: "201000000001@s.whatsapp.net",
    type: "text",
    text: "hello",
    status: "scheduled",
    scheduleAt: new Date(Date.now() + 3_600_000),
    ...overrides,
    ...{ jobId },
  });
  return jobId;
}

/** A PATCH carrying a replacement file, the way the dialog sends one. */
function patchWithFile(jobId, fields = {}) {
  const request = send("patch", `/api/queue/${jobId}`);
  for (const [key, value] of Object.entries(fields)) {
    request.field(key, value);
  }
  return request.attach("media", pngBytes(), "new.png");
}

describe("retyping a queued message", () => {
  it("turns a text message into an image and keeps the schedule", async () => {
    const when = new Date(Date.now() + 7_200_000);
    const jobId = await queueJob({ scheduleAt: when });

    const response = await patchWithFile(jobId, {
      type: "image",
      caption: "now a picture",
    });

    expect(response.status).toBe(200);
    const stored = await MessageQueue.findOne({ jobId }).lean();
    expect(stored.type).toBe("image");
    expect(stored.caption).toBe("now a picture");
    expect(stored.mediaPath).toBeTruthy();
    expect(fs.existsSync(stored.mediaPath)).toBe(true);
    // The whole point of editing rather than rebuilding: the recipient and the
    // send time are what the operator did *not* want to change.
    expect(stored.jid).toBe("201000000001@s.whatsapp.net");
    expect(new Date(stored.scheduleAt).getTime()).toBe(when.getTime());
  });

  it("carries the words across when the field they live in changes", async () => {
    // A text message keeps its body in `text` and a media message in
    // `caption`. Retyping without moving it would silently blank the message.
    const jobId = await queueJob({ text: "the announcement" });

    await patchWithFile(jobId, { type: "image" });

    const stored = await MessageQueue.findOne({ jobId }).lean();
    expect(stored.caption).toBe("the announcement");
    expect(stored.text).toBeNull();
  });

  it("deletes the file the edit replaced", async () => {
    const jobId = await queueJob({ type: "text", text: "hi" });
    await patchWithFile(jobId, { type: "image" });
    const first = (await MessageQueue.findOne({ jobId }).lean()).mediaPath;

    await patchWithFile(jobId, { type: "image" });
    const second = (await MessageQueue.findOne({ jobId }).lean()).mediaPath;

    expect(second).not.toBe(first);
    expect(fs.existsSync(second)).toBe(true);
    // `uploads/` is scratch space and the queue owns what is in it. Leaving
    // the old copy behind fills a disk one edit at a time.
    expect(fs.existsSync(first)).toBe(false);
  });

  it("leaves the attachment alone when only the caption changed", async () => {
    const jobId = await queueJob({ type: "text" });
    await patchWithFile(jobId, { type: "image" });
    const media = (await MessageQueue.findOne({ jobId }).lean()).mediaPath;

    await send("patch", `/api/queue/${jobId}`)
      .send({ caption: "reworded" })
      .set("Content-Type", "application/json");

    const stored = await MessageQueue.findOne({ jobId }).lean();
    expect(stored.caption).toBe("reworded");
    // No `media` part is "leave them alone", which is not the same request as
    // an empty one.
    expect(stored.mediaPath).toBe(media);
    expect(fs.existsSync(media)).toBe(true);
  });

  it("drops the interactive payload when the message stops being a poll", async () => {
    const jobId = await queueJob({
      type: "poll",
      text: "Which day?",
      interactive: { question: "Which day?", options: ["Mon", "Tue"] },
    });

    await send("patch", `/api/queue/${jobId}`)
      .send({ type: "text", text: "never mind" })
      .set("Content-Type", "application/json");

    const stored = await MessageQueue.findOne({ jobId }).lean();
    expect(stored.type).toBe("text");
    expect(stored.text).toBe("never mind");
    // A poll's `text` is a rendering of its question; leaving the payload
    // behind would send that rendering alongside a message that is not a poll.
    expect(stored.interactive ?? null).toBeNull();
  });
});

describe("what the destination refuses", () => {
  it("will not put a document on a channel", async () => {
    const jobId = await queueJob({ jid: "1234567890@newsletter" });

    const response = await patchWithFile(jobId, { type: "document" });

    expect(response.status).toBe(400);
    expect(String(response.body.error)).toMatch(/channel/i);
    const stored = await MessageQueue.findOne({ jobId }).lean();
    expect(stored.type).toBe("text");
  });

  it("will not put an album on a status update", async () => {
    const jobId = await queueJob({ jid: "status@broadcast" });

    const response = await send("patch", `/api/queue/${jobId}`)
      .field("type", "album")
      .attach("media", pngBytes(), "a.png")
      .attach("media", pngBytes(), "b.png");

    expect(response.status).toBe(400);
    expect(String(response.body.error)).toMatch(/status/i);
  });

  it("deletes the upload a refusal never used", async () => {
    const jobId = await queueJob({ jid: "1234567890@newsletter" });
    const before = fs.readdirSync(config.uploadsDir).length;

    await patchWithFile(jobId, { type: "document" });

    // The bytes were on disk before the rule ran. A 400 that leaves them there
    // is the leak this assertion exists for.
    expect(fs.readdirSync(config.uploadsDir).length).toBe(before);
  });

  it("refuses an album of one, which is a photo", async () => {
    const jobId = await queueJob();

    const response = await patchWithFile(jobId, { type: "album" });

    expect(response.status).toBe(400);
    expect(String(response.body.error)).toMatch(/two/i);
  });

  it("refuses a media type that arrived with no file", async () => {
    const jobId = await queueJob();

    const response = await send("patch", `/api/queue/${jobId}`)
      .send({ type: "video" })
      .set("Content-Type", "application/json");

    expect(response.status).toBe(400);
    expect(String(response.body.error)).toMatch(/file/i);
  });

  it("refuses a type this app does not send", async () => {
    const jobId = await queueJob();

    const response = await send("patch", `/api/queue/${jobId}`)
      .send({ type: "sticker", text: "hi" })
      .set("Content-Type", "application/json");

    expect(response.status).toBe(400);
  });
});

describe("a message that has already gone", () => {
  it("cannot be retyped, whatever the request asks for", async () => {
    // WhatsApp's edit replaces the body text of a message already on someone's
    // phone. There is no operation that turns a delivered photo into a video,
    // so this is a platform limit rather than a policy — and the endpoint has
    // to enforce it, because the dialog is not evidence.
    const jobId = await queueJob({
      status: "completed",
      messageKey: JSON.stringify({ id: "ABC", remoteJid: "x@s.whatsapp.net" }),
      sentAt: new Date(),
      createdAt: new Date(),
    });

    const response = await patchWithFile(jobId, { type: "image" });

    expect(response.status).toBe(400);
    const stored = await MessageQueue.findOne({ jobId }).lean();
    expect(stored.type).toBe("text");
  });
});

/**
 * The cases a review found after the first pass, each of which the endpoint
 * answered wrongly and silently.
 */
describe("what the first pass got wrong", () => {
  it("keeps an album's files when only the caption changes", async () => {
    // An album stores its files in `mediaPaths` and never sets `mediaPath`.
    const jobId = await queueJob({
      type: "album",
      caption: "old words",
      mediaPaths: ["/tmp/a.png", "/tmp/b.png"],
    });

    const response = await send("patch", `/api/queue/${jobId}`)
      .send({ caption: "new words" })
      .set("Content-Type", "application/json");

    expect(response.status).toBe(200);
    const stored = await MessageQueue.findOne({ jobId }).lean();
    expect(stored.caption).toBe("new words");
    expect(stored.mediaPaths).toEqual(["/tmp/a.png", "/tmp/b.png"]);
  });

  it("moves an album's files to mediaPath when it becomes a single image", async () => {
    // Without this the row is `type: image, mediaPath: null` beside a
    // populated `mediaPaths` — a record that contradicts its own type, and
    // whose picture every reader of `mediaPath` reports as absent.
    const jobId = await queueJob({
      type: "album",
      caption: "three of them",
      mediaPaths: ["/tmp/a.png", "/tmp/b.png", "/tmp/c.png"],
    });

    await send("patch", `/api/queue/${jobId}`)
      .send({ type: "image" })
      .set("Content-Type", "application/json");

    const stored = await MessageQueue.findOne({ jobId }).lean();
    expect(stored.type).toBe("image");
    expect(stored.mediaPath).toBe("/tmp/a.png");
    expect(stored.mediaPaths).toEqual([]);
  });

  it("does not leave a poll's question on the image it became", async () => {
    // The dialog always sends a caption, so the guard that cleared `text` only
    // when the caption was omitted never ran. `messageMirror` reads
    // `caption || text`, so the poll's rendered question went out as the
    // photo's caption.
    const jobId = await queueJob({
      type: "poll",
      text: "Which day?\n- Mon\n- Tue",
      interactive: { question: "Which day?", options: ["Mon", "Tue"] },
    });

    await patchWithFile(jobId, { type: "image", caption: "" });

    const stored = await MessageQueue.findOne({ jobId }).lean();
    expect(stored.type).toBe("image");
    expect(stored.text).toBeNull();
    expect(stored.interactive ?? null).toBeNull();
  });

  it("treats a caption-only multipart edit as leaving the files alone", async () => {
    // multer reports `req.files = []` for every multipart request, so the
    // shape of that field cannot distinguish "no attachments were sent" from
    // "replace the attachments with nothing". Without the explicit flag this
    // wiped the picture off the message and deleted the file.
    const jobId = await queueJob({ type: "text" });
    await patchWithFile(jobId, { type: "image" });
    const media = (await MessageQueue.findOne({ jobId }).lean()).mediaPath;

    const response = await send("patch", `/api/queue/${jobId}`).field(
      "caption",
      "reworded, as a form",
    );

    expect(response.status).toBe(200);
    const stored = await MessageQueue.findOne({ jobId }).lean();
    expect(stored.caption).toBe("reworded, as a form");
    expect(stored.mediaPath).toBe(media);
    expect(fs.existsSync(media)).toBe(true);
  });

  it("does not keep a file a delivered edit never used", async () => {
    // The delivered branch rewrites text on WhatsApp and ignores `mediaPaths`
    // entirely, so anything uploaded alongside has no record naming it.
    const jobId = await queueJob({
      status: "completed",
      messageKey: JSON.stringify({ id: "ABC", remoteJid: "x@s.whatsapp.net" }),
      sentAt: new Date(),
      createdAt: new Date(),
    });
    const before = fs.readdirSync(config.uploadsDir).length;

    await patchWithFile(jobId, { text: "corrected" });

    expect(fs.readdirSync(config.uploadsDir).length).toBe(before);
  });

  it("refuses a malformed interactive payload instead of silently reverting", async () => {
    const jobId = await queueJob({
      type: "poll",
      text: "Which day?",
      interactive: { question: "Which day?", options: ["Mon", "Tue"] },
    });

    const response = await send("patch", `/api/queue/${jobId}`).field(
      "interactive",
      "{not json",
    );

    // Falling back to the stored payload answered 200 "Message updated"
    // having changed nothing at all.
    expect(response.status).toBe(400);
  });
});
