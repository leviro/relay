import fs from "node:fs";
import path from "node:path";
import { config } from "../../src/lib/config.js";
import { MessageQueue } from "../../src/models/MessageQueue.js";
import { TelegramMessage } from "../../src/models/TelegramMessage.js";
import { pngBytes } from "./fixtures.js";
import { clearCollections, clearMediaDirs } from "./harness.js";
import { browser, createAdmin, login, startHttpApp } from "./httpHarness.js";

/**
 * Reading one job, and looking at the file it is about to send.
 *
 * Both exist for the calendar. Its events are a summary projection built for
 * drawing a month — a time, a name, a type — so a card there could be read and
 * not acted on: no id to copy, no error text, and none of the verbs the same
 * message accepts one screen over. `GET /queue/:jobId` is the read that closes
 * that, and `GET /api/media/job/:jobId/file` is the picture, which for a
 * message uploaded from Compose is not a gallery item and had no URL at all.
 *
 * The media route is the one with a sharp edge: it opens a path that came out
 * of the database, and a path in a database was a request parameter once. The
 * containment tests below are the point of this file.
 */

let http;
let agent;
let send;

beforeAll(async () => {
  http = await startHttpApp();
}, 120_000);

afterAll(async () => {
  await http?.stop();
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

/** A real file inside the uploads directory, and its absolute path. */
function writeUpload(name, bytes = pngBytes()) {
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const filePath = path.join(config.uploadsDir, name);
  fs.writeFileSync(filePath, bytes);
  return filePath;
}

/** Collect a response body as raw bytes rather than letting superagent guess. */
function binaryParser(res, callback) {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
}

describe("GET /queue/:jobId", () => {
  it("answers with the job DTO a details dialog renders", async () => {
    const jobId = await queueJob({ text: "the body" });

    const res = await send("get", `/api/queue/${jobId}`);

    expect(res.status).toBe(200);
    expect(res.body.data.job).toMatchObject({
      job_id: jobId,
      platform: "whatsapp",
      status: "scheduled",
      text: "the body",
    });
    // The server's own verdict on which verbs the row may offer, which is the
    // reason the calendar reads the job at all rather than guessing from an
    // event's status.
    expect(res.body.data.job.revision).toEqual(
      expect.objectContaining({ canEdit: expect.any(Boolean) }),
    );
  });

  it("finds a Telegram job under the same id space", async () => {
    await TelegramMessage.create({
      jobId: "tg-1",
      chatId: "-100200",
      chatLabel: "TG Team",
      type: "text",
      text: "hello",
      status: "scheduled",
      scheduleAt: new Date(Date.now() + 3_600_000),
    });

    const res = await send("get", "/api/queue/tg-1");

    expect(res.status).toBe(200);
    expect(res.body.data.job).toMatchObject({
      job_id: "tg-1",
      platform: "telegram",
    });
  });

  it("answers 404 for an id nothing holds", async () => {
    // A projected recurring occurrence whose series has since been cancelled
    // reaches here, and the page says so rather than opening an empty dialog.
    const res = await send("get", "/api/queue/no-such-job");
    expect(res.status).toBe(404);
  });

  it("refuses a request with no session", async () => {
    const jobId = await queueJob();
    const res = await http
      .newAgent()
      .get(`/api/queue/${jobId}`)
      .set("X-Requested-With", "wa-scheduler-spa");
    expect(res.status).toBe(401);
  });
});

describe("GET /api/media/job/:jobId/file", () => {
  it("serves the upload a queued message is holding", async () => {
    const bytes = pngBytes();
    const filePath = writeUpload("queued.png", bytes);
    const jobId = await queueJob({ type: "image", mediaPath: filePath });

    const res = await agent
      .get(`/api/media/job/${jobId}/file`)
      .buffer(true)
      .parse(binaryParser);

    expect(res.status).toBe(200);
    expect(res.body.equals(bytes)).toBe(true);
  });

  it("reads mediaPaths[0] for an album", async () => {
    const bytes = pngBytes();
    const filePath = writeUpload("album-1.png", bytes);
    const jobId = await queueJob({ type: "album", mediaPaths: [filePath] });

    const res = await agent
      .get(`/api/media/job/${jobId}/file`)
      .buffer(true)
      .parse(binaryParser);

    expect(res.status).toBe(200);
    expect(res.body.equals(bytes)).toBe(true);
  });

  it("refuses a path outside the uploads directory", async () => {
    /**
     * The whole reason this route validates rather than trusts. The stored
     * path is not attacker-controlled today — multer chose it — but it is one
     * schema change or one import path away from being, and `res.sendFile` on
     * an unchecked absolute path reads any file the process can.
     */
    const outside = path.join(path.dirname(config.uploadsDir), "secret.txt");
    fs.writeFileSync(outside, "not yours");
    const jobId = await queueJob({ type: "image", mediaPath: outside });

    const res = await agent.get(`/api/media/job/${jobId}/file`);

    expect(res.status).toBe(404);
    fs.rmSync(outside, { force: true });
  });

  it("refuses a traversal that resolves out of the uploads directory", async () => {
    const jobId = await queueJob({
      type: "image",
      mediaPath: path.join(config.uploadsDir, "..", "..", "etc", "hosts"),
    });

    const res = await agent.get(`/api/media/job/${jobId}/file`);

    expect(res.status).toBe(404);
  });

  it("refuses a sibling directory whose name merely starts the same", async () => {
    // `startsWith` on the string accepts `<uploads>-elsewhere`; `path.relative`
    // does not, which is why the check is written the way it is.
    const sibling = `${config.uploadsDir}-elsewhere`;
    fs.mkdirSync(sibling, { recursive: true });
    const filePath = path.join(sibling, "sneaky.png");
    fs.writeFileSync(filePath, pngBytes());
    const jobId = await queueJob({ type: "image", mediaPath: filePath });

    const res = await agent.get(`/api/media/job/${jobId}/file`);

    expect(res.status).toBe(404);
    fs.rmSync(sibling, { recursive: true, force: true });
  });

  it("renders a photo in place, and downloads anything else", async () => {
    const photo = await queueJob({
      type: "image",
      mediaPath: writeUpload("shot.png"),
    });
    const doc = await queueJob({
      type: "document",
      mediaPath: writeUpload("report.pdf"),
    });

    const shown = await agent.get(`/api/media/job/${photo}/file`);
    const downloaded = await agent.get(`/api/media/job/${doc}/file`);

    expect(shown.headers["content-disposition"]).toBe("inline");
    // A PDF opened in the origin's own context is a document of this site as
    // far as the browser is concerned, which is why the gallery route beside
    // this one has always drawn the same line.
    expect(downloaded.headers["content-disposition"]).toBe("attachment");
  });

  it("refuses to render markup an image message happens to be carrying", async () => {
    /**
     * The reason the disposition is not decided by the message type alone.
     * `res.sendFile` types the response from the **extension**, and the
     * extension came out of an upload — so an `image` job holding an `.svg`
     * would be served `image/svg+xml` and, opened directly, would run script
     * with the operator's session in scope. `image/svg+xml` is not in the
     * default `ALLOWED_MIME_TYPES`, but that list is operator-editable, and a
     * setting an operator may widen is not a security control.
     */
    const jobId = await queueJob({
      type: "image",
      mediaPath: writeUpload("logo.svg", Buffer.from("<svg/>")),
    });

    const res = await agent.get(`/api/media/job/${jobId}/file`);

    expect(res.headers["content-disposition"]).toBe("attachment");
  });

  it("answers 404 once the file has been swept after delivery", async () => {
    // The queue deletes a message's upload when it is sent, so the row keeps a
    // path to something that is gone. Not an error state — the details dialog
    // only asks for this while the message is still queued.
    const jobId = await queueJob({
      type: "image",
      status: "completed",
      mediaPath: path.join(config.uploadsDir, "already-deleted.png"),
    });

    const res = await agent.get(`/api/media/job/${jobId}/file`);

    expect(res.status).toBe(404);
  });

  it("answers 404 for a text message, which has no media at all", async () => {
    const jobId = await queueJob();
    const res = await agent.get(`/api/media/job/${jobId}/file`);
    expect(res.status).toBe(404);
  });

  it("refuses a request with no session", async () => {
    const filePath = writeUpload("private.png");
    const jobId = await queueJob({ type: "image", mediaPath: filePath });

    // No `X-Requested-With` on purpose: this route is mounted ahead of
    // `internalOnly` so an `<img>` tag can load it, and `requireAuth` is the
    // only thing standing in front of the operator's media.
    const res = await http.newAgent().get(`/api/media/job/${jobId}/file`);

    expect(res.status).toBe(401);
  });
});
