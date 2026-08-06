#!/usr/bin/env node
/**
 * Copy the emoji database out of `emoji-picker-element-data` and into
 * `public/emoji/`, and write the licence notices that go with it.
 *
 * **Self-hosted rather than the CDN the library defaults to.** There is no CDN
 * in this app's CSP and the dashboard is expected to work on a LAN with no
 * outbound internet, so a picker fetching `cdn.jsdelivr.net` would render empty
 * in exactly the deployment that needs it most.
 *
 * **No artwork.** The database is names, tags and codepoints — the emoji
 * themselves are drawn by whatever font the viewer's device already has. That
 * is what keeps this free of the licence obligations every emoji *image* set
 * carries (Apple's is restricted to Apple platforms; Twemoji and OpenMoji
 * require visible attribution wherever the artwork appears).
 *
 * The obligations that do apply are the ordinary permissive kind — reproduce
 * the licence text in the distribution, nothing shown to the end user:
 *
 *   emoji-picker-element        Apache-2.0
 *   emoji-picker-element-data   Apache-2.0  (data derived from Emojibase, MIT)
 *
 * so this writes `THIRD_PARTY_NOTICES.txt` and `LICENSES/` at the repo root and
 * they ship with the product.
 *
 * Run with `npm run build:emoji-data`.
 */

import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(root, "public/emoji");
const LICENSE_DIR = path.join(root, "LICENSES");

/**
 * The `emojibase` shortcode set, which is the library's own default and the
 * one whose `annotation`/`tags` drive search. The alternatives (github,
 * iamcal, joypixels, cldr) differ only in shortcodes, which this app does not
 * use — it inserts the character itself.
 */
const DATA_SOURCE = "en/emojibase/data.json";

/**
 * Only English ships. `emoji-picker-element-data` has no Arabic build, so an
 * Arabic operator gets English search terms; the picker's own chrome is
 * translated separately from the library's bundled `i18n/ar.js`. Shipping a
 * second language's data would be 400 KB for a locale that does not exist.
 */
const OUT_FILE = "en.json";

const NOTICES = [
  {
    name: "emoji-picker-element",
    licence: "Apache-2.0",
    package: "emoji-picker-element",
    file: "emoji-picker-element-LICENSE.txt",
    note: "The picker component itself.",
  },
  {
    name: "emoji-picker-element-data",
    licence: "Apache-2.0",
    package: "emoji-picker-element-data",
    file: "emoji-picker-element-data-LICENSE.txt",
    note: "The emoji database, derived from Emojibase (MIT). Names, tags and codepoints only — no artwork.",
  },
];

async function main() {
  await fsp.mkdir(OUT_DIR, { recursive: true });
  await fsp.mkdir(LICENSE_DIR, { recursive: true });

  const source = path.join(
    root,
    "node_modules/emoji-picker-element-data",
    DATA_SOURCE,
  );
  let data;
  try {
    data = await fsp.readFile(source);
  } catch {
    console.error(
      "Missing emoji-picker-element-data — run: npm install emoji-picker-element-data",
    );
    process.exit(1);
  }
  await fsp.writeFile(path.join(OUT_DIR, OUT_FILE), data);

  const lines = [];
  for (const notice of NOTICES) {
    const licencePath = path.join(
      root,
      "node_modules",
      notice.package,
      "LICENSE",
    );
    try {
      await fsp.copyFile(licencePath, path.join(LICENSE_DIR, notice.file));
    } catch {
      console.warn(`  (no LICENSE file found for ${notice.package})`);
    }
    lines.push(
      `${notice.name} — ${notice.licence}\n  ${notice.note}\n  Licence text: LICENSES/${notice.file}`,
    );
  }

  await fsp.writeFile(
    path.join(root, "THIRD_PARTY_NOTICES.txt"),
    `This product includes third-party software.\n\n${lines.join("\n\n")}\n\nNo emoji artwork is bundled. Emoji are rendered by the font already\ninstalled on the viewer's own device.\n`,
  );

  const count = JSON.parse(data.toString("utf8")).length;
  console.log(
    `Wrote public/emoji/${OUT_FILE} — ${count} emoji, ${Math.round(data.length / 1024)} KB`,
  );
  console.log("Wrote THIRD_PARTY_NOTICES.txt and LICENSES/");
}

main();
