#!/usr/bin/env node
/**
 * Pack an emoji artwork sheet so the picker can draw one style everywhere.
 *
 * A codepoint has no appearance of its own — the browser draws it with
 * whichever emoji font the machine has, so the same message looks like Noto on
 * Linux, Segoe on Windows and Apple's set on a Mac. Choosing a style means
 * shipping the pictures.
 *
 * These are sprite sheets: one PNG holding every emoji on a fixed grid, plus a
 * map from character to cell. One request and one decode instead of ~1,900,
 * and the CSS is a `background-position` per emoji.
 *
 * **The source packages are not dependencies.** `emoji-datasource-apple`
 * unpacks to over 100 MB for a 3.6 MB sheet, which no `npm install` should
 * have to pay for. Install the one you want, run this, and commit the output:
 *
 *   npm install --no-save emoji-datasource-apple
 *   npm run build:emoji-sheets
 *
 * A note on the artwork itself, recorded here because it is easy to lose: the
 * Apple set is Apple's, licensed for use on Apple platforms. The npm package's
 * MIT licence covers Cal Henderson's *data*, not the images it ships. Twitter's
 * (Twemoji) is CC-BY 4.0 and Google's Noto is OFL, both of which can be
 * redistributed with attribution. Pick accordingly for anything public.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(root, "public/emoji/sheets");

/** Styles this script knows how to pack, in the order they are offered. */
const STYLES = [
  { key: "apple", package: "emoji-datasource-apple", folder: "apple" },
  { key: "twitter", package: "emoji-datasource-twitter", folder: "twitter" },
  { key: "google", package: "emoji-datasource-google", folder: "google" },
  { key: "facebook", package: "emoji-datasource-facebook", folder: "facebook" },
];

/**
 * The 32px sheet (2108×2108, ~1.4 MB), not the 64px one (4092×4092, ~3.7 MB).
 *
 * A CSS sprite on a 62×62 grid is drawn at `background-size: 6200%`, so the
 * browser holds a decoded bitmap 62× the element on each axis. At 64px that is
 * 16.7 million pixels — around 67 MB of RGBA — and paint starts dropping
 * cells. At 32px it is a quarter of that and renders reliably, while still
 * being sharp at the ~22px the picker draws and on a 2× display.
 */
const SHEET_FILE = "sheets-128/32.png";

/**
 * A lookup key from emoji-datasource's `unified` field.
 *
 * `U+FE0F` is the "render this as emoji" hint. Datasets disagree about whether
 * it belongs in the sequence — emoji-mart's ❤️ carries it, emoji-datasource's
 * `unified` does not — so both sides drop it and agree. The client computes
 * the same key from the character itself in `client/src/lib/emojiSheet.js`;
 * the two must not drift.
 *
 * The input is always a hex string like "1F600" or "1F1FA-1F1F8", never a
 * character — an earlier version accepted both and told them apart by looking
 * for a dash, which quietly read the five *characters* of "1F600" as five
 * codepoints. Every single-codepoint emoji got a garbage key, and the only
 * symptom was artwork that silently fell back to the system font.
 *
 * @param {string} unified
 * @returns {string}
 */
function unifiedKey(unified) {
  return unified
    .split("-")
    .map((point) => point.toUpperCase())
    .filter((point) => point !== "FE0F")
    .join("-");
}

/**
 * @param {{key: string, package: string, folder: string}} style
 * @returns {boolean} whether it was packed
 */
function packStyle(style) {
  const base = path.join(root, "node_modules", style.package);
  const dataFile = path.join(base, "emoji.json");
  const sheetFile = path.join(base, "img", style.folder, SHEET_FILE);
  if (!fs.existsSync(dataFile) || !fs.existsSync(sheetFile)) return false;

  const data = JSON.parse(fs.readFileSync(dataFile, "utf8"));
  const hasImage = `has_img_${style.folder}`;

  const map = {};
  let cols = 0;
  let rows = 0;
  for (const emoji of data) {
    // A set does not necessarily draw every emoji in the dataset; a missing
    // one falls back to the system font rather than showing an empty cell.
    if (emoji[hasImage] === false) continue;
    map[unifiedKey(emoji.unified)] = [emoji.sheet_x, emoji.sheet_y];
    cols = Math.max(cols, emoji.sheet_x + 1);
    rows = Math.max(rows, emoji.sheet_y + 1);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.copyFileSync(sheetFile, path.join(OUT_DIR, `${style.key}.png`));
  fs.writeFileSync(
    path.join(OUT_DIR, `${style.key}.json`),
    JSON.stringify({ cols, rows, map }),
  );

  const png = Math.round(fs.statSync(sheetFile).size / 1024);
  const json = Math.round(
    fs.statSync(path.join(OUT_DIR, `${style.key}.json`)).size / 1024,
  );
  console.log(
    `${style.key}: ${Object.keys(map).length} emoji on a ${cols}×${rows} grid — ${png} KB png, ${json} KB map`,
  );
  return true;
}

function main() {
  const packed = STYLES.filter(packStyle);
  if (packed.length === 0) {
    console.error(
      `No emoji artwork found. Install one of:\n${STYLES.map(
        (style) => `  npm install --no-save ${style.package}`,
      ).join("\n")}`,
    );
    process.exit(1);
  }
  // The manifest is what the client reads to know which styles exist, so a
  // deployment that packed only one does not offer the others.
  fs.writeFileSync(
    path.join(OUT_DIR, "index.json"),
    JSON.stringify(packed.map((style) => style.key)),
  );
  console.log(`Wrote ${packed.length} style(s) to public/emoji/sheets/`);
}

main();
