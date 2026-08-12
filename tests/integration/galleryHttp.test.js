import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { config } from "../../src/lib/config.js";
import { GalleryItem } from "../../src/models/GalleryItem.js";
import { Settings } from "../../src/models/Settings.js";
import { clearCollections, ensureIndexes } from "./harness.js";
import {
  browser,
  createAdmin,
  INTERNAL_HEADER,
  login,
  startHttpApp,
} from "./httpHarness.js";

/**
 * The gallery, over HTTP, with real files on a real disk.
 *
 * The gallery is the one place in this app where an operator's bytes are kept
 * rather than deleted after a send, and the routes that read them are mounted
 * ahead of `internalOnly` so an `<img src>` can reach them. That combination —
 * stored bytes, served from this origin, reachable by a plain GET — is the
 * shape of a stored-XSS bug, so what the response says about a file matters as
 * much as which file it is:
 *
 * - **Only images, video and audio are `inline`.** Everything else is
 *   `attachment`. An HTML file rendered inline would execute in the
 *   dashboard's own origin, with the session cookie, and nothing about the
 *   upload path prevents storing one — `.html` is not in the allowlist, but
 *   the check that matters is the one at read time.
 * - **The path is built from the stored UUID, never from the request.**
 *   `galleryFilePath` refuses anything resolving outside the gallery root, and
 *   this exercises that through the route rather than only as a unit.
 * - **Deleting removes the bytes.** A record-only delete leaves the quota
 *   correct and the disk filling.
 *
 * `DATA_ROOT` is a temporary directory (see `tests/integration/setup.js`), so
 * every file written here is thrown away with it.
 */

let http;
let agent;
let send;

beforeAll(async () => {
  http = await startHttpApp();
  await ensureIndexes(GalleryItem, Settings);
}, 120_000);

afterAll(async () => {
  await http?.stop();
});

beforeEach(async () => {
  await clearCollections();
  await fsp.rm(config.galleryDir, { recursive: true, force: true });
  agent = http.newAgent();
  await login(agent, await createAdmin());
  send = await browser(agent);
});

/** A one-pixel PNG, with the signature `fileSignature.js` checks for. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** A PDF, which is allowed and is not previewable. */
const PDF = Buffer.concat([
  Buffer.from("%PDF-1.4\n"),
  Buffer.from("1 0 obj<</Type/Catalog>>endobj\ntrailer<<>>\n%%EOF\n"),
]);

/** Upload one file through the real multipart route. */
function upload(buffer, filename, contentType, fields = {}) {
  const req = send("post", "/api/gallery");
  for (const [key, value] of Object.entries(fields)) req.field(key, value);
  return req.attach("media", buffer, { filename, contentType });
}

describe("what an upload puts on disk", () => {
  it("stores the bytes under a generated name and reports usage", async () => {
    const res = await upload(PNG, "logo.png", "image/png", {
      title: "Logo",
      tags: "brand, header",
    });

    expect(res.status).toBe(200);
    const [item] = res.body.data.items;
    expect(item.title).toBe("Logo");
    expect(item.tags).toEqual(["brand", "header"]);
    expect(res.body.data.usage.usedBytes).toBe(PNG.length);

    // The name on disk is a UUID, not the operator's filename: two people
    // uploading `logo.png` must not collide, and a crafted name must not
    // decide a path.
    const stored = await GalleryItem.findById(item.id).lean();
    expect(stored.storedName).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(stored.originalName).toBe("logo.png");
    const onDisk = await fsp.readFile(
      path.join(config.galleryDir, stored.storedName),
    );
    expect(onDisk.equals(PNG)).toBe(true);
  });

  /**
   * The temp upload is a copy, and the gallery keeps its own. Leaving the
   * first behind is how `uploads/` grows without bound — the send path's
   * delete-after-delivery never sees these.
   */
  it("leaves no file behind in the uploads directory", async () => {
    await upload(PNG, "logo.png", "image/png");

    // Directories are part of the layout (`uploads/templates`); a *file* is
    // the leak.
    const entries = fs.existsSync(config.uploadsDir)
      ? await fsp.readdir(config.uploadsDir, { withFileTypes: true })
      : [];
    expect(entries.filter((e) => e.isFile()).map((e) => e.name)).toEqual([]);
  });

  /**
   * Identical bytes are one item. Without this a scheduled campaign re-using
   * the same header image would spend quota on every upload.
   */
  it("deduplicates identical bytes instead of storing them twice", async () => {
    const first = await upload(PNG, "logo.png", "image/png");
    const second = await upload(PNG, "logo-copy.png", "image/png");

    expect(second.body.data.items[0].deduplicated).toBe(true);
    expect(second.body.data.items[0].id).toBe(first.body.data.items[0].id);
    expect(await GalleryItem.countDocuments()).toBe(1);
    expect((await fsp.readdir(config.galleryDir)).length).toBe(1);
  });

  /**
   * The declared type is the client's word. `handleUploadErrors` reads the
   * leading bytes after multer has written the file, and a contradiction is
   * the upload being refused — not a stored file with a wrong label.
   */
  it("refuses bytes that contradict the declared type", async () => {
    const res = await upload(
      Buffer.from("<html><script>alert(1)</script></html>"),
      "totally.png",
      "image/png",
    );

    expect(res.status).toBe(400);
    expect(await GalleryItem.countDocuments()).toBe(0);
    const written = fs.existsSync(config.galleryDir)
      ? await fsp.readdir(config.galleryDir)
      : [];
    expect(written).toEqual([]);
  });

  it("refuses a type that is not on the allowlist", async () => {
    const res = await upload(
      Buffer.from("#!/bin/sh\necho hi\n"),
      "run.sh",
      "application/x-sh",
    );

    expect(res.status).toBe(400);
    expect(await GalleryItem.countDocuments()).toBe(0);
  });

  it("refuses a request with no file at all", async () => {
    const res = await send("post", "/api/gallery").field("title", "Nothing");

    expect(res.status).toBe(400);
  });
});

describe("the quota is a real limit", () => {
  it("refuses an upload that would cross it and keeps the bytes off disk", async () => {
    await Settings.updateOne(
      {},
      { $set: { maxGalleryBytes: 10 } },
      { upsert: true },
    );

    const res = await upload(PNG, "logo.png", "image/png");

    expect(res.status).toBe(400);
    expect(res.body.message ?? res.body.error).toMatch(/Gallery is full/i);
    expect(await GalleryItem.countDocuments()).toBe(0);
    const written = fs.existsSync(config.galleryDir)
      ? await fsp.readdir(config.galleryDir)
      : [];
    expect(written).toEqual([]);
  });

  it("refuses a limit above the hard ceiling", async () => {
    const res = await send("put", "/api/gallery/storage/limit").send({
      maxGalleryMb: Math.floor(config.gallery.hardMaxBytes / 1024 / 1024) + 1,
    });

    expect(res.status).toBe(400);
    expect((await Settings.findOne().lean())?.maxGalleryBytes).toBeUndefined();
  });

  it.each([
    ["zero", 0],
    ["negative", -5],
    ["not a number", "lots"],
  ])("refuses a %s limit", async (_label, maxGalleryMb) => {
    const res = await send("put", "/api/gallery/storage/limit").send({
      maxGalleryMb,
    });

    expect(res.status).toBe(400);
  });

  /**
   * Shrinking below current usage blocks new uploads rather than deleting
   * anything. Deleting would be the app throwing away media the operator
   * chose to keep, to satisfy a number they typed by mistake.
   */
  it("allows a limit below current usage without removing anything", async () => {
    await upload(PNG, "logo.png", "image/png");

    const res = await send("put", "/api/gallery/storage/limit").send({
      maxGalleryMb: 0.00001,
    });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/below current usage/i);
    expect(await GalleryItem.countDocuments()).toBe(1);
  });

  /**
   * `/storage/limit` is declared before `/:id`. Reverse them and this is read
   * as a gallery id, which answers 404 for a route that exists.
   */
  it("reads /storage/limit as a route, not as an id", async () => {
    const res = await send("get", "/api/gallery/storage/limit").send();

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty("hardMaxBytes");
    expect(res.body.data).toHaveProperty("usage");
  });
});

describe("serving a stored file", () => {
  async function storedPng() {
    const res = await upload(PNG, "logo.png", "image/png");
    return res.body.data.items[0].id;
  }

  /**
   * The mount-position test. An `<img>` sends the session cookie and nothing
   * else; move this router below `internalOnly` and every picture in the
   * gallery becomes a broken image with no error to explain it.
   */
  it("serves the bytes to a request with no X-Requested-With", async () => {
    const id = await storedPng();

    const res = await agent.get(`/api/media/gallery/${id}/file`);

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("image/png");
    expect(Buffer.from(res.body).equals(PNG)).toBe(true);
  });

  it("refuses it without a session", async () => {
    const id = await storedPng();

    const res = await http.newAgent().get(`/api/media/gallery/${id}/file`);

    expect(res.status).toBe(401);
  });

  it("previews an image inline", async () => {
    const id = await storedPng();

    const res = await agent.get(`/api/media/gallery/${id}/file`);

    expect(res.headers["content-disposition"]).toMatch(/^inline;/);
  });

  /**
   * The one that matters. A document served `inline` runs in this origin;
   * served `attachment` it is downloaded. `nosniff` from helmet is the other
   * half, and both are asserted because either alone is insufficient.
   */
  it("downloads anything that is not image, video or audio", async () => {
    const res = await upload(PDF, "invoice.pdf", "application/pdf");
    const id = res.body.data.items[0].id;

    const file = await agent.get(`/api/media/gallery/${id}/file`);

    expect(file.status).toBe(200);
    expect(file.headers["content-disposition"]).toMatch(/^attachment;/);
    expect(file.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("answers 404 for an id that is not a gallery item", async () => {
    const res = await agent.get(
      "/api/media/gallery/507f1f77bcf86cd799439011/file",
    );

    expect(res.status).toBe(404);
  });

  /**
   * `storedName` is written by the server, so this can only happen through a
   * second bug — but it is the last line before an arbitrary file read, and
   * the guard is one `startsWith` that a refactor could drop without any test
   * noticing.
   */
  it("refuses to read outside the gallery root even for a tampered record", async () => {
    const id = await storedPng();
    await GalleryItem.updateOne(
      { _id: id },
      { $set: { storedName: "../../../../etc/passwd" } },
    );

    const res = await agent.get(`/api/media/gallery/${id}/file`);

    expect(res.status).toBe(404);
    expect(res.text ?? "").not.toContain("root:");
  });
});

describe("deleting takes the bytes with it", () => {
  it("removes the file from disk and frees the quota", async () => {
    const created = await upload(PNG, "logo.png", "image/png");
    const id = created.body.data.items[0].id;
    const stored = await GalleryItem.findById(id).lean();
    const onDisk = path.join(config.galleryDir, stored.storedName);
    expect(fs.existsSync(onDisk)).toBe(true);

    const res = await send("delete", `/api/gallery/${id}`).send();

    expect(res.status).toBe(200);
    expect(res.body.data.usage.usedBytes).toBe(0);
    expect(fs.existsSync(onDisk)).toBe(false);
    expect(await GalleryItem.countDocuments()).toBe(0);
  });

  it("answers 404 for a second delete rather than reporting success", async () => {
    const created = await upload(PNG, "logo.png", "image/png");
    const id = created.body.data.items[0].id;

    await send("delete", `/api/gallery/${id}`).send();
    const again = await send("delete", `/api/gallery/${id}`).send();

    expect(again.status).toBe(404);
  });

  it("records the deletion in the audit log", async () => {
    const created = await upload(PNG, "logo.png", "image/png");
    const id = created.body.data.items[0].id;

    await send("delete", `/api/gallery/${id}`).send();

    const { AuditLog } = await import("../../src/models/AuditLog.js");
    const entry = await AuditLog.findOne({ action: "gallery.delete" }).lean();
    expect(entry).toBeTruthy();
    expect(entry.details.galleryId).toBe(id);
  });
});

describe("the gate in front of the gallery routes", () => {
  it("hides the JSON routes from a request with no X-Requested-With", async () => {
    const res = await agent.get("/api/gallery");

    expect(res.status).toBe(404);
  });

  it("refuses an upload with no CSRF token", async () => {
    const res = await agent
      .post("/api/gallery")
      .set(...INTERNAL_HEADER)
      .attach("media", PNG, { filename: "logo.png", contentType: "image/png" });

    expect(res.status).toBe(403);
    expect(await GalleryItem.countDocuments()).toBe(0);
  });

  /**
   * CSRF is mounted ahead of the routers, so a signed-out browser is stopped
   * there first and never reaches `requireAuth` — 403, not 401. The token has
   * to be fetched for the assertion to be about authentication at all.
   */
  it("refuses a delete without a session", async () => {
    const created = await upload(PNG, "logo.png", "image/png");
    const id = created.body.data.items[0].id;

    const anon = http.newAgent();
    const anonSend = await browser(anon);
    const res = await anonSend("delete", `/api/gallery/${id}`).send();

    expect(res.status).toBe(401);
    expect(await GalleryItem.countDocuments()).toBe(1);
  });
});
