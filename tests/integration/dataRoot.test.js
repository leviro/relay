import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { config } from "../../src/lib/config.js";
import { GalleryItem } from "../../src/models/GalleryItem.js";
import { clearCollections, ensureIndexes, startRedis } from "./harness.js";
import { browser, createAdmin, login, startHttpApp } from "./httpHarness.js";

/**
 * `DATA_ROOT` relocates everything this app writes — or it does not.
 *
 * The four directories are advertised as a single relocatable root:
 *
 *     DATA_ROOT/data      DATA_ROOT/uploads
 *     DATA_ROOT/gallery   DATA_ROOT/logs
 *
 * A *partial* honouring of that is worse than none, and in two specific ways
 * this suite exists to catch:
 *
 * 1. **A writer and a reader that disagree.** The public API's multer wrote to
 *    a relative `"uploads/"` — resolved against the process's working
 *    directory — while the worker reads `config.uploadsDir`. With `DATA_ROOT`
 *    set those are different directories, so a media message accepted over
 *    `/api/v1` was written somewhere the send path would never look. The job
 *    queues, the worker runs, and the file is not there.
 * 2. **A serve path that disagrees with the write path.** `GET /uploads/...`
 *    was `express.static(__dirname + "/../uploads")` — the *code* tree — so
 *    with `DATA_ROOT` set every uploaded file 404'd from the URL the app
 *    itself hands out.
 *
 * `tests/integration/setup.js` already points `DATA_ROOT` at a temporary
 * directory, which is the only reason this file can assert anything: the paths
 * below are all *outside* the repository, and the last test proves it.
 */

let http;
let redis;
let agent;
let send;
let queues;
let redisConnection;

/** The temporary root this whole run is confined to. */
const DATA_ROOT = path.dirname(config.uploadsDir);

beforeAll(async () => {
  // Redis first, and the environment pointed at it before anything imports
  // `config/redis.js` — every upload here ends in a queued job, and without a
  // reachable Redis the send paths answer 500 and prove nothing about paths.
  redis = await startRedis();
  process.env.REDIS_HOST = "127.0.0.1";
  process.env.REDIS_PORT = String(redis.port);

  http = await startHttpApp();
  await ensureIndexes(GalleryItem);

  ({ redisConnection } = await import("../../src/config/redis.js"));
  if (redisConnection.status === "wait") await redisConnection.connect();
  queues = await import("../../src/queues/messageQueue.js");
}, 120_000);

afterAll(async () => {
  await queues?.closeMessageQueue().catch(() => {});
  await redisConnection?.quit().catch(() => {});
  await http?.stop();
  await redis?.stop();
});

beforeEach(async () => {
  await clearCollections();
  await queues.messageQueue.obliterate({ force: true });
  // Files outlive a collection drop, and two tests here assert *exactly one*
  // new file — which counts the previous test's leftovers otherwise.
  for (const dir of [config.galleryDir, config.uploadsDir]) {
    await fsp.rm(dir, { recursive: true, force: true });
  }
  agent = http.newAgent();
  await login(agent, await createAdmin());
  send = await browser(agent);
});

/** A one-pixel PNG, with the signature `fileSignature.js` checks for. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** Collect a response body as raw bytes rather than letting superagent guess. */
function binaryParser(res, callback) {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
}

/** Files directly inside a directory, or `[]` when it does not exist. */
async function filesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => e.name);
}

describe("the four directories are all under DATA_ROOT", () => {
  /**
   * The invariant itself, asserted against config rather than assumed. Every
   * other test in this file is only meaningful because this one holds.
   */
  it("resolves every state path beneath the configured root", () => {
    expect(DATA_ROOT).not.toBe(config.rootDir);
    for (const dir of [
      config.dataDir,
      config.uploadsDir,
      config.galleryDir,
      config.logsDir,
    ]) {
      expect(path.dirname(dir)).toBe(DATA_ROOT);
      // And none of them is inside the checked-out code.
      expect(dir.startsWith(`${config.rootDir}${path.sep}`)).toBe(false);
    }
    expect(path.basename(config.dataDir)).toBe("data");
    expect(path.basename(config.uploadsDir)).toBe("uploads");
    expect(path.basename(config.galleryDir)).toBe("gallery");
    expect(path.basename(config.logsDir)).toBe("logs");
  });
});

describe("a dashboard upload", () => {
  it("writes the file under DATA_ROOT/uploads and serves it from there", async () => {
    const before = await filesIn(config.uploadsDir);

    const res = await send("post", "/api/compose")
      .field("targetType", "jid")
      .field("target", "201000000001@s.whatsapp.net")
      .field("messageType", "image")
      .field("caption", "under the root")
      .attach("media", PNG, { filename: "shot.png", contentType: "image/png" });

    expect(res.status).toBe(200);

    // Exactly one new file, and it is under DATA_ROOT — not in the repository.
    const after = await filesIn(config.uploadsDir);
    const added = after.filter((name) => !before.includes(name));
    expect(added).toHaveLength(1);

    const stored = path.join(config.uploadsDir, added[0]);
    expect(fs.readFileSync(stored).equals(PNG)).toBe(true);

    /**
     * And the route the app itself hands out finds it. This is the half that
     * was broken: the static mount pointed at the *code* tree, so the write
     * succeeded and every read 404'd.
     */
    const served = await agent
      .get(`/uploads/${added[0]}`)
      // Buffered raw: superagent parses by content-type, and an `image/png`
      // body arrives as `{}` rather than as the bytes.
      .buffer(true)
      .parse(binaryParser);
    expect(served.status).toBe(200);
    expect(served.body.equals(PNG)).toBe(true);
  });

  it("refuses to serve an upload to a request with no session", async () => {
    // The relocation must not have quietly removed the auth in front of it.
    const res = await http.newAgent().get("/uploads/anything.png");
    expect(res.status).toBe(401);
  });
});

describe("the public API's upload", () => {
  /**
   * `/api/v1/messages/send` had its own multer with a *relative* destination,
   * so its files landed relative to the process's working directory while the
   * worker looked under `DATA_ROOT`. Nothing errored; the file simply was not
   * where the send path expected it.
   */
  it("writes under DATA_ROOT/uploads, not the working directory", async () => {
    const { createToken } = await import("../../src/services/apiTokens.js");
    const { token } = await createToken({
      name: "data-root probe",
      createdBy: "test",
    });
    const before = await filesIn(config.uploadsDir);
    const cwdUploads = path.join(process.cwd(), "uploads");
    const cwdBefore = await filesIn(cwdUploads);

    // Scheduled rather than immediate: an immediate send is refused while
    // WhatsApp is disconnected and the controller deletes the upload on its way
    // out, so the file would be gone before this could look at it. A scheduled
    // job keeps its media by definition — that is the whole point of the file
    // being on disk rather than in the request.
    const scheduleAt = new Date(Date.now() + 3_600_000).toISOString();
    const res = await http
      .newAgent()
      .post("/api/v1/messages/schedule")
      .set("X-API-Key", token)
      .field("to", "201000000002@s.whatsapp.net")
      .field("type", "image")
      .field("caption", "via the public API")
      .field("scheduleAt", scheduleAt)
      .attach("media", PNG, { filename: "api.png", contentType: "image/png" });

    // 201: the public surface answers "created" for a queued job.
    expect(res.status).toBe(201);

    const added = (await filesIn(config.uploadsDir)).filter(
      (name) => !before.includes(name),
    );
    expect(added).toHaveLength(1);

    // And nothing was written into the repository's own `uploads/`.
    expect(await filesIn(cwdUploads)).toEqual(cwdBefore);
  });
});

describe("the gallery", () => {
  it("keeps its files under DATA_ROOT/gallery", async () => {
    const res = await send("post", "/api/gallery").attach("media", PNG, {
      filename: "keep.png",
      contentType: "image/png",
    });
    expect(res.status).toBe(200);

    const item = await GalleryItem.findById(res.body.data.items[0].id).lean();
    const stored = path.join(config.galleryDir, item.storedName);
    expect(fs.existsSync(stored)).toBe(true);
    expect(fs.readFileSync(stored).equals(PNG)).toBe(true);

    // Deliberately outside `uploads/`, so the send path's delete-after-delivery
    // sweep can never reach media the operator chose to keep.
    expect(
      config.galleryDir.startsWith(`${config.uploadsDir}${path.sep}`),
    ).toBe(false);
  });
});

describe("a backup archive", () => {
  /**
   * The archive is built in the worker and the gallery is written by the API.
   * In Docker those are separate containers, so this is exactly the pair that
   * has to agree on where the bytes are — see `compose.yaml`, where they share
   * one `DATA_ROOT` volume for this reason.
   */
  it("reads the gallery from DATA_ROOT rather than the code tree", async () => {
    const uploaded = await send("post", "/api/gallery").attach("media", PNG, {
      filename: "archived.png",
      contentType: "image/png",
    });
    const item = await GalleryItem.findById(
      uploaded.body.data.items[0].id,
    ).lean();

    // The file the API just wrote is the only thing in the gallery, so the
    // archive's own count is the observable answer to "which directory did it
    // read". Nothing else on this machine has one file in it by coincidence.
    expect(await filesIn(config.galleryDir)).toEqual([item.storedName]);

    const { buildBackupArchive } = await import(
      "../../src/services/backupArchive.js"
    );
    const built = await buildBackupArchive({
      contents: { database: false, gallery: true },
      fileName: "data-root-check.tar.gz",
    });

    try {
      expect(built.sizeBytes).toBeGreaterThan(0);
      // Exactly the one gallery file, found under DATA_ROOT. Pointed at the
      // code tree it would be zero.
      expect(built.fileCount).toBe(1);
      // The archive itself stages in `os.tmpdir()`, deliberately: it is a
      // scratch file deleted after upload, and a multi-gigabyte one on the
      // operator's state volume would be worse than one on the writable layer.
    } finally {
      await built.cleanup();
    }
  });
});

describe("nothing reaches the repository", () => {
  /**
   * The point of the whole file. If any writer ignores `DATA_ROOT`, it lands
   * here — in a developer's checkout, or in a container's read-only image
   * layer.
   */
  it("leaves the checked-out tree's state directories untouched", async () => {
    // A before/after comparison, not "these are empty": a developer's checkout
    // may already hold logs from running the app by hand, and asserting the
    // absolute state would be testing their machine rather than this code.
    const names = ["data", "uploads", "gallery", "logs"];
    const before = {};
    for (const name of names) {
      before[name] = await filesIn(path.join(config.rootDir, name));
    }

    await send("post", "/api/gallery").attach("media", PNG, {
      filename: "sweep.png",
      contentType: "image/png",
    });
    await send("post", "/api/compose")
      .field("targetType", "jid")
      .field("target", "201000000003@s.whatsapp.net")
      .field("messageType", "image")
      .attach("media", PNG, {
        filename: "sweep2.png",
        contentType: "image/png",
      });

    for (const name of names) {
      const after = await filesIn(path.join(config.rootDir, name));
      expect({ [name]: after }).toEqual({ [name]: before[name] });
    }
  });
});
