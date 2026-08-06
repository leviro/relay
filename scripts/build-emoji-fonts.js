#!/usr/bin/env node
/**
 * Fetch the emoji fonts the operator can choose between.
 *
 * **Why a font and not a sprite sheet.** The message is typed into a
 * `<textarea>`, which renders text and nothing else — no images, no
 * per-character styling — so no image-based approach can ever reach it. A
 * colour font can: adding it *after* the UI font in a `font-family` stack
 * makes the browser fall back to it per character, so Latin and Arabic keep
 * coming from the interface font while emoji come from the chosen set.
 *
 * **Why these three.** This project is resold, so the artwork has to be
 * licensed for redistribution. Apple's is not — it is licensed for use on
 * Apple platforms, and the MIT licence on `emoji-datasource-apple` covers Cal
 * Henderson's *data*, not the images. These three are:
 *
 *   Twemoji   CC-BY 4.0     © Twitter, Inc and other contributors
 *   Noto      OFL-1.1       © Google
 *   OpenMoji  CC BY-SA 4.0  © OpenMoji contributors, HfG Schwäbisch Gmünd
 *
 * CC-BY and CC BY-SA both require attribution, which is why `index.json`
 * carries it and the Settings page shows it. Do not drop that.
 *
 * The files are downloaded from their projects' own releases and committed, so
 * a deployment needs neither this script nor network access. Re-run it to
 * update:  npm run build:emoji-fonts
 */

import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(root, "public/emoji/fonts");

/**
 * @type {{key: string, file: string, url: string, format: string,
 *   name: string, licence: string, credit: string, url_project: string}[]}
 */
const FONTS = [
  {
    key: "twemoji",
    name: "Twemoji",
    // COLR/CPAL vector outlines, which is why it is a fraction of the size of
    // the bitmap fonts below.
    file: "twemoji.ttf",
    format: "truetype",
    url: "https://github.com/mozilla/twemoji-colr/releases/latest/download/Twemoji.Mozilla.ttf",
    licence: "CC-BY 4.0",
    credit: "© Twitter, Inc and other contributors",
    url_project: "https://github.com/jdecked/twemoji",
  },
  {
    key: "noto",
    name: "Noto Color Emoji",
    file: "noto.woff2",
    format: "woff2",
    url: "https://cdn.jsdelivr.net/npm/@fontsource/noto-color-emoji@5/files/noto-color-emoji-emoji-400-normal.woff2",
    licence: "OFL-1.1",
    credit: "© Google",
    url_project: "https://github.com/googlefonts/noto-emoji",
  },
  {
    key: "openmoji",
    name: "OpenMoji",
    file: "openmoji.woff2",
    format: "woff2",
    // The CBDT (bitmap) build, not the smaller `picosvgz` COLRv1 one: rendered
    // side by side, picosvgz drew 2 of 9 test emoji in current Chromium and
    // left the rest blank. Half the file size is worth nothing if most of the
    // set does not appear.
    url: "https://github.com/hfg-gmuend/openmoji/releases/latest/download/openmoji-font.zip",
    zipEntry: "OpenMoji-color-cbdt/OpenMoji-color-cbdt.woff2",
    licence: "CC BY-SA 4.0",
    credit: "© OpenMoji contributors, HfG Schwäbisch Gmünd",
    url_project: "https://openmoji.org",
  },
];

const FETCH_TIMEOUT_MS = 180_000;

/**
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
async function download(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }
    return Buffer.from(await response.arrayBuffer());
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Pull one file out of a zip without a dependency.
 *
 * Only stored and deflated entries, which is all these archives use. Reading
 * the central directory rather than scanning for local headers, because that
 * is the only place a name and its offset are reliably paired.
 *
 * @param {Buffer} zip
 * @param {string} wanted
 * @returns {Promise<Buffer>}
 */
async function extractFromZip(zip, wanted) {
  const zlib = await import("node:zlib");
  // End of central directory: signature, then the directory's offset.
  let eocd = zip.length - 22;
  while (eocd >= 0 && zip.readUInt32LE(eocd) !== 0x06054b50) eocd -= 1;
  if (eocd < 0) throw new Error("Not a zip archive");

  let offset = zip.readUInt32LE(eocd + 16);
  const count = zip.readUInt16LE(eocd + 10);

  for (let i = 0; i < count; i += 1) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) break;
    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const nameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const localOffset = zip.readUInt32LE(offset + 42);
    const name = zip.toString("utf8", offset + 46, offset + 46 + nameLength);

    if (name === wanted) {
      // The local header repeats the name and extra fields with its own
      // lengths, which are not always the directory's.
      const localName = zip.readUInt16LE(localOffset + 26);
      const localExtra = zip.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localName + localExtra;
      const body = zip.subarray(start, start + compressedSize);
      return method === 0 ? body : zlib.inflateRawSync(body);
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`${wanted} not found in the archive`);
}

async function main() {
  await fsp.mkdir(OUT_DIR, { recursive: true });
  const manifest = [];

  for (const font of FONTS) {
    process.stdout.write(`${font.key}: downloading… `);
    try {
      const payload = await download(font.url);
      const body = font.zipEntry
        ? await extractFromZip(payload, font.zipEntry)
        : payload;
      await fsp.writeFile(path.join(OUT_DIR, font.file), body);

      manifest.push({
        key: font.key,
        name: font.name,
        file: font.file,
        format: font.format,
        bytes: body.length,
        licence: font.licence,
        credit: font.credit,
        url: font.url_project,
      });
      console.log(`${Math.round(body.length / 1024)} KB`);
    } catch (error) {
      // One project's release being unreachable must not lose the others.
      console.log(`failed — ${error.message}`);
    }
  }

  if (manifest.length === 0) {
    console.error("No emoji fonts could be fetched.");
    process.exit(1);
  }

  await fsp.writeFile(
    path.join(OUT_DIR, "index.json"),
    JSON.stringify(manifest, null, 2),
  );
  // A licence file beside the artwork, so it travels with it.
  await fsp.writeFile(
    path.join(OUT_DIR, "ATTRIBUTION.txt"),
    `${manifest
      .map(
        (font) =>
          `${font.name} — ${font.licence}\n  ${font.credit}\n  ${font.url}`,
      )
      .join("\n\n")}\n`,
  );
  console.log(`Wrote ${manifest.length} font(s) to public/emoji/fonts/`);
}

main();
