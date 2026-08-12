import { deflateRawSync } from "node:zlib";
import { expect, test } from "@playwright/test";

/**
 * Uploading a file, through the UI, to the real server.
 *
 * This is the one path where a lie is cheap and the consequence is a file on
 * disk. `fileFilter` can only read the MIME type the *client* declared, so the
 * allowlist alone answers a question nobody is asking; the second half of the
 * check reads the file's own leading bytes after multer has written it. The
 * integration suite proves that check works over HTTP. What only a browser can
 * add is that a person can reach it, that the picker is wired to it, and that
 * the outcome — accepted, deduplicated, or rejected — is *visible* rather than
 * a silent no-op.
 *
 * Every file here is built from bytes in this file, never read off the
 * machine: pointing an upload test at something already in `public/` makes it
 * depend on a file nobody thinks of as a fixture, and the day it is optimised
 * away the failure reads as a code regression.
 *
 * Uploads land in the run's own throwaway `DATA_ROOT`, which
 * `scripts/e2e-server.mjs` removes on exit.
 */

/** A 1×1 PNG, assembled so every byte is accounted for. */
function pngBytes() {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (buffer) => {
    let c = 0xffffffff;
    for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  const raw = Buffer.from([0x00, 0xff, 0x00, 0x00, 0xff]);
  const deflated = Buffer.concat([
    Buffer.from([0x78, 0x01]),
    deflateRawSync(raw),
    Buffer.alloc(4), // adler placeholder — decoders this test never runs
  ]);

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflated),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * HTML wearing a PNG's name and MIME type.
 *
 * `curl -F "media=@shell.html;type=image/png"` is the whole attack, and this
 * is the browser spelling of it. Nothing about the request distinguishes it
 * from an honest upload except the bytes.
 */
const spoofedPng = () => ({
  name: "totally-a-picture.png",
  mimeType: "image/png",
  buffer: Buffer.from("<html><script>alert(1)</script></html>", "utf8"),
});

const honestPng = (name = "pixel.png") => ({
  name,
  mimeType: "image/png",
  buffer: pngBytes(),
});

/** The hidden `<input type=file>` behind the Upload button. */
const picker = (page) => page.locator('input[type="file"]');

test.describe("the gallery upload", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/gallery");
    await expect(
      page.getByRole("heading", { name: /gallery/i }).first(),
    ).toBeVisible();
  });

  test("a real image is accepted and appears in the gallery", async ({
    page,
  }) => {
    const before = await page.locator("img").count();
    await picker(page).setInputFiles(honestPng("accepted.png"));

    // The confirmation is built from the response's counts rather than
    // echoing the server's English prose, so this reads the same in Arabic.
    await expect(page.getByText(/added 1 file/i)).toBeVisible();
    await expect
      .poll(async () => page.locator("img").count(), { timeout: 10_000 })
      .toBeGreaterThan(before);
  });

  test("a file that lies about its type is rejected, and named", async ({
    page,
  }) => {
    // Rejected on its bytes, not on its name or its declared type — both of
    // which say "image/png" here, and both of which the client wrote. And the
    // message names the file and says what was wrong with it: "upload failed"
    // over a five-file batch tells an operator nothing they can act on.
    await picker(page).setInputFiles(spoofedPng());

    await expect(
      page.getByText(
        /totally-a-picture\.png does not contain the image\/png data/i,
      ),
    ).toBeVisible();
  });

  test("a rejected upload does not leave the button stuck", async ({
    page,
  }) => {
    // The `finally` that clears `uploading` and resets the input. Without it a
    // single bad file ends the session's ability to upload anything, with a
    // spinner and no explanation.
    await picker(page).setInputFiles(spoofedPng());
    await expect(page.getByText(/does not contain/i)).toBeVisible();

    await expect(
      page.getByRole("button", { name: /upload media/i }),
    ).toBeEnabled();
    await picker(page).setInputFiles(honestPng("after-a-rejection.png"));
    await expect(page.getByText(/added 1 file/i)).toBeVisible();
  });

  test("the same file twice is reused, not stored twice", async ({ page }) => {
    // Deduplicated by content hash, and *said so* — an operator who is told
    // "added 1 file" twice has no way to know their quota was only charged
    // once, and will go looking for the duplicate.
    const file = honestPng("deduplicate-me.png");
    await picker(page).setInputFiles(file);
    await expect(page.getByText(/added 1 file/i)).toBeVisible();

    await picker(page).setInputFiles(file);
    await expect(page.getByText(/already existed/i)).toBeVisible();
  });

  test("several files at once are reported as several", async ({ page }) => {
    await picker(page).setInputFiles([
      honestPng("batch-one.png"),
      honestPng("batch-two.png"),
    ]);
    await expect(page.getByText(/added 2 files/i)).toBeVisible();
  });

  test("one bad file fails the whole batch, and says which one", async ({
    page,
  }) => {
    // The check runs in `handleUploadErrors`, after multer has written every
    // file and before the controller sees any of them, so a batch is
    // all-or-nothing. That is the safe direction: the operator resubmits
    // without the bad file, rather than being told half of it worked and
    // having to work out which half. What matters is that the message names
    // the offender — "upload failed" over five files is not actionable.
    await picker(page).setInputFiles([
      honestPng("mixed-good.png"),
      spoofedPng(),
    ]);

    await expect(page.getByText(/totally-a-picture\.png/)).toBeVisible();
    await expect(page.getByText(/added \d+ files?/i)).toHaveCount(0);
  });

  test("nothing throws on the way through", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await picker(page).setInputFiles(honestPng("quiet.png"));
    await expect(page.getByText(/added 1 file/i)).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe("attaching media in Compose", () => {
  /** Switch to Media and attach a file, returning nothing. */
  async function attach(page, file) {
    await page.goto("/compose");
    await page.getByRole("tab", { name: /^media$/i }).click();
    await page.locator('input[type="file"]').first().setInputFiles(file);
  }

  test("a picked file is listed before anything is sent", async ({ page }) => {
    // Compose holds attachments client-side until submit, so this is the last
    // point at which an operator can see what they are about to send. An image
    // is shown as a thumbnail rather than a name — a filename tells nobody
    // which picture it is — so the count is what says the pick landed.
    await attach(page, honestPng("attached.png"));

    await expect(page.getByText(/attached files \(1\)/i)).toBeVisible();
  });

  test("each attachment says what it is, by name", async ({ page }) => {
    // The tile and its remove button both carry the file's name, so a screen
    // reader user can tell four attachments apart and knows which one a click
    // discards. Before this, the remove button was an icon font inside a bare
    // `<button>` and announced itself as nothing at all.
    await attach(page, honestPng("named.png"));

    await expect(
      page.getByRole("button", { name: /view named\.png/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /remove named\.png/i }),
    ).toBeVisible();
  });

  test("an attachment can be removed again", async ({ page }) => {
    await attach(page, honestPng("remove-me.png"));
    await expect(page.getByText(/attached files \(1\)/i)).toBeVisible();

    await page.getByRole("button", { name: /remove remove-me\.png/i }).click();

    await expect(page.getByText(/attached files/i)).toHaveCount(0);
  });
});
