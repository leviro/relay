#!/usr/bin/env node
/**
 * Pack emoji-mart's dataset into the shape the picker already reads.
 *
 * Two things this is careful about.
 *
 * **It is an asset, not an import.** The output lands in `public/emoji/` and
 * nothing in the bundle references it, so the browser only ever requests it
 * after the operator turns the setting on. Importing it — even lazily — would
 * make the bundler emit a chunk that the module graph can pull in on its own.
 *
 * **It is the same shape as the built-in set** (`client/src/lib/emojiData.js`):
 * groups of `"<char> <keywords>"` strings. That means the picker has one code
 * path for both, and switching between them is swapping an array rather than
 * branching through every render.
 *
 * The `native` set is the one to use: its `skins[].native` holds the actual
 * Unicode character, which is what gets typed into a message. The image sets
 * describe sprite sheets, which is where the "several megabytes" figure comes
 * from and which nothing here needs.
 *
 * Run with `npm run build:emoji`.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(
  root,
  "node_modules/@emoji-mart/data/sets/15/native.json",
);
const OUT_DIR = path.join(root, "public/emoji");
const OUT_FILE = path.join(OUT_DIR, "full.json");

/** emoji-mart's category ids, mapped onto the picker's tab icons. */
const CATEGORY_ICONS = {
  people: "fa-face-smile",
  nature: "fa-paw",
  foods: "fa-utensils",
  activity: "fa-futbol",
  places: "fa-plane",
  objects: "fa-lightbulb",
  symbols: "fa-check",
  flags: "fa-flag",
  frequent: "fa-clock-rotate-left",
};

function main() {
  if (!fs.existsSync(SOURCE)) {
    console.error(
      `Missing ${path.relative(root, SOURCE)} — run: npm install @emoji-mart/data`,
    );
    process.exit(1);
  }

  const data = JSON.parse(fs.readFileSync(SOURCE, "utf8"));
  const groups = [];

  for (const category of data.categories) {
    if (category.id === "frequent") continue; // the picker keeps its own
    const items = [];
    for (const id of category.emojis) {
      const emoji = data.emojis[id];
      const native = emoji?.skins?.[0]?.native;
      if (!native) continue;
      // Name first, then keywords, deduplicated: emoji-mart repeats the name's
      // own words in `keywords` for most entries.
      const terms = new Set(
        `${emoji.name} ${(emoji.keywords ?? []).join(" ")}`
          .toLowerCase()
          .split(/[\s_-]+/)
          .filter(Boolean),
      );
      items.push(`${native} ${[...terms].join(" ")}`);
    }
    if (items.length === 0) continue;
    groups.push({
      key: category.id,
      icon: CATEGORY_ICONS[category.id] ?? "fa-icons",
      items,
    });
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  // Not pretty-printed: this is downloaded, not read.
  fs.writeFileSync(OUT_FILE, JSON.stringify(groups));

  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  const kb = Math.round(fs.statSync(OUT_FILE).size / 1024);
  console.log(
    `Wrote ${path.relative(root, OUT_FILE)} — ${total} emoji in ${groups.length} groups, ${kb} KB`,
  );
}

main();
