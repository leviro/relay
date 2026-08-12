import fs from "node:fs";
import { config } from "../../src/lib/config.js";
import { GalleryItem } from "../../src/models/GalleryItem.js";
import {
  csvBytes,
  filler,
  htmlPretendingToBePng,
  jpegBytes,
  mp4Bytes,
  pdfBytes,
  pngBytes,
  zipBytes,
} from "./fixtures.js";
import { clearCollections, clearMediaDirs } from "./harness.js";
import { browser, createAdmin, login, startHttpApp } from "./httpHarness.js";

/**
 * What actually reaches disk when a file is uploaded.
 *
 * `fileFilter` can only read `file.mimetype`, and that is a header the *client*
 * wrote — `curl -F "media=@shell.html;type=image/png"` satisfies it. So the
 * allowlist alone answers a question nobody is asking, and the second half of
 * the check (reading the file's own leading bytes, after multer has written
 * it) is the part worth testing over HTTP rather than in isolation: it runs in
 * `handleUploadErrors`, after the route's multer instance, and only an actual
 * request exercises that pairing.
 *
 * Every file here is generated from bytes in `fixtures.js`, never read off the
 * machine, and everything is written under a throwaway `DATA_ROOT` — the
 * developer's own `uploads/` and `gallery/` are never touched.
 */

let http;
let agent;
let admin;

beforeAll(async () => {
  http = await startHttpApp();
});

afterAll(async () => {
  await http?.stop();
});

beforeEach(async () => {
  await clearCollections();
  await clearMediaDirs();
  agent = http.newAgent();
  admin = await createAdmin();
  await login(agent, admin);
});

/**
 * Files — not directories — currently in a media directory.
 *
 * `uploads/templates/` is created at import time by `routes/templates.js`, so
 * counting entries rather than files would report one leftover on every
 * assertion.
 *
 * @param {string} dir
 */
function filesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
    .map((entry) => entry.name);
}

const uploadedFiles = () => filesIn(config.uploadsDir);
const galleryFiles = () => filesIn(config.galleryDir);

describe("the gallery accepts what it says it accepts", () => {
  test("a real PNG is stored, and the row describes it", async () => {
    const send = await browser(agent);
    const res = await send("post", "/api/gallery").attach("media", pngBytes(), {
      filename: "sunset.png",
      contentType: "image/png",
    });

    expect(res.status).toBe(200);
    const rows = await GalleryItem.find({});
    expect(rows).toHaveLength(1);
    expect(rows[0].mimeType).toBe("image/png");
    expect(galleryFiles()).toHaveLength(1);
  });

  test("a JPEG is accepted under the standard spelling", async () => {
    const send = await browser(agent);
    const res = await send("post", "/api/gallery").attach(
      "media",
      jpegBytes(),
      { filename: "photo.jpg", contentType: "image/jpeg" },
    );

    expect(res.status).toBe(200);
    await expect(GalleryItem.countDocuments({})).resolves.toBe(1);
  });

  test("`image/jpg` is refused by the allowlist, before the bytes are read", async () => {
    // Worth pinning down because the two layers disagree on purpose.
    // `fileSignature.js` treats `image/jpg` and `image/jpeg` as the same
    // format, so a *declaration* of one against bytes of the other is not a
    // contradiction — but `ALLOWED_MIME_TYPES` lists only `image/jpeg`, and
    // that gate runs first. Browsers send `image/jpeg`; a client sending
    // `image/jpg` is not one.
    const send = await browser(agent);
    const res = await send("post", "/api/gallery").attach(
      "media",
      jpegBytes(),
      { filename: "photo.jpg", contentType: "image/jpg" },
    );

    expect(res.status).toBe(400);
    expect(uploadedFiles()).toHaveLength(0);
  });

  test("several files in one request all land", async () => {
    const send = await browser(agent);
    const res = await send("post", "/api/gallery")
      .attach("media", pngBytes(), {
        filename: "a.png",
        contentType: "image/png",
      })
      .attach("media", mp4Bytes(), {
        filename: "b.mp4",
        contentType: "video/mp4",
      });

    expect(res.status).toBe(200);
    await expect(GalleryItem.countDocuments({})).resolves.toBe(2);
  });
});

describe("a file that lies about itself", () => {
  test("HTML declared as image/png is refused", async () => {
    // The whole reason the content check exists. The declaration passes the
    // allowlist; the bytes do not.
    const send = await browser(agent);
    const res = await send("post", "/api/gallery").attach(
      "media",
      htmlPretendingToBePng(),
      { filename: "shell.png", contentType: "image/png" },
    );

    expect(res.status).toBe(400);
    await expect(GalleryItem.countDocuments({})).resolves.toBe(0);
  });

  test("and nothing it wrote is left behind", async () => {
    // A rejected upload has already been written to disk by multer before
    // anything can read its bytes. Leaving it there is a disk that fills up
    // with files nobody can see or delete from the UI.
    const send = await browser(agent);
    await send("post", "/api/gallery").attach(
      "media",
      htmlPretendingToBePng(),
      { filename: "shell.png", contentType: "image/png" },
    );

    expect(uploadedFiles()).toHaveLength(0);
    expect(galleryFiles()).toHaveLength(0);
  });

  test("a PDF renamed to .png and declared image/png is refused", async () => {
    // Both halves are real formats on the allowlist; they just are not each
    // other. Only the bytes can tell.
    const send = await browser(agent);
    const res = await send("post", "/api/gallery").attach("media", pdfBytes(), {
      filename: "invoice.png",
      contentType: "image/png",
    });

    expect(res.status).toBe(400);
    await expect(GalleryItem.countDocuments({})).resolves.toBe(0);
  });

  test("a type that is not on the allowlist at all is refused by name", async () => {
    const send = await browser(agent);
    const res = await send("post", "/api/gallery").attach(
      "media",
      Buffer.from("#!/bin/sh\nrm -rf /\n"),
      { filename: "run.sh", contentType: "application/x-sh" },
    );

    expect(res.status).toBe(400);
    // Named, not a bare 500: the operator can act on "that type is not
    // accepted" and cannot act on "internal server error".
    expect(res.body.error).toMatch(/x-sh|type/i);
    expect(uploadedFiles()).toHaveLength(0);
  });
});

describe("the cases the check must not over-reject", () => {
  test("a .docx is a ZIP by its bytes, and that is not a contradiction", async () => {
    // Every OOXML and OpenDocument format is a ZIP archive. Treating the
    // container signature as a mismatch would reject every Word document.
    const send = await browser(agent);
    const res = await send("post", "/api/gallery").attach(
      "media",
      zipBytes("word/document.xml", "<w:document/>"),
      {
        filename: "report.docx",
        contentType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      },
    );

    expect(res.status).toBe(200);
    await expect(GalleryItem.countDocuments({})).resolves.toBe(1);
  });

  test("a CSV has no signature to check, and is accepted on its declaration", async () => {
    const send = await browser(agent);
    const res = await send("post", "/api/gallery").attach("media", csvBytes(), {
      filename: "list.csv",
      contentType: "text/csv",
    });

    expect(res.status).toBe(200);
  });
});

describe("size", () => {
  test("a file over the configured limit is refused, and says the limit", async () => {
    const limit = config.upload.maxFileSize;
    const send = await browser(agent);
    const res = await send("post", "/api/gallery").attach(
      "media",
      Buffer.concat([pngBytes(), filler(limit + 1024)]),
      { filename: "huge.png", contentType: "image/png" },
    );

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/size|large|MB/i);
    expect(uploadedFiles()).toHaveLength(0);
    await expect(GalleryItem.countDocuments({})).resolves.toBe(0);
  });

  test("a zero-byte file is refused rather than stored as a blank", async () => {
    const send = await browser(agent);
    const res = await send("post", "/api/gallery").attach(
      "media",
      Buffer.alloc(0),
      { filename: "empty.png", contentType: "image/png" },
    );

    // Zero bytes cannot be a PNG: there is a signature to check and it is
    // absent, which is the "no evidence where evidence was due" case.
    expect(res.status).toBe(400);
    await expect(GalleryItem.countDocuments({})).resolves.toBe(0);
  });
});

describe("who may upload", () => {
  test("an anonymous request never reaches multer", async () => {
    const anon = http.newAgent();
    const send = await browser(anon);
    const res = await send("post", "/api/gallery").attach("media", pngBytes(), {
      filename: "sunset.png",
      contentType: "image/png",
    });

    expect(res.status).toBe(401);
    expect(uploadedFiles()).toHaveLength(0);
    expect(galleryFiles()).toHaveLength(0);
  });

  test("an upload without a CSRF token is refused", async () => {
    const res = await agent
      .post("/api/gallery")
      .set("X-Requested-With", "wa-scheduler-spa")
      .attach("media", pngBytes(), {
        filename: "sunset.png",
        contentType: "image/png",
      });

    expect(res.status).toBe(403);
    await expect(GalleryItem.countDocuments({})).resolves.toBe(0);
  });
});

describe("the spreadsheet import turns the check off, deliberately", () => {
  test("a .csv Windows declared as application/vnd.ms-excel is still accepted", async () => {
    // Excel-installed Windows sends that mime type for a plain `.csv`, which
    // is why this mount filters by extension and skips the content check: a
    // CSV has no signature, and the parser it feeds is the real validation.
    const send = await browser(agent);
    const res = await send("post", "/api/contacts/upload").attach(
      "file",
      csvBytes([
        ["name", "phone"],
        ["Sara", "+201000000000"],
      ]),
      { filename: "contacts.csv", contentType: "application/vnd.ms-excel" },
    );

    expect(res.status).toBeLessThan(400);
  });

  test("but an executable named .csv is still refused, by extension", async () => {
    const send = await browser(agent);
    const res = await send("post", "/api/contacts/upload").attach(
      "file",
      Buffer.from("MZ\x90\x00"),
      { filename: "payload.exe", contentType: "text/csv" },
    );

    expect(res.status).toBe(400);
    expect(uploadedFiles()).toHaveLength(0);
  });
});
