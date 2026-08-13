#!/usr/bin/env node
/**
 * One-off repair for text mangled by the old input-escaping middleware.
 *
 * Until this was fixed, `sanitizeBody()` HTML-escaped every string in every
 * request body before it reached a controller, so user text was stored escaped:
 * a fenced code block came back as `&#x60;&#x60;&#x60;`, a cron expression as
 * `*&#x2F;15 * * * *`, an apostrophe as `&#x27;`. New writes are clean; rows
 * written while the bug was live are not, and nothing else will repair them.
 *
 * The old escape was a single pass over `[&<>"'\`=/]`, one character to one
 * entity, so decoding those eight entities is its exact inverse — text the user
 * typed as `&amp;` was stored as `&amp;amp;` and comes back as `&amp;`.
 *
 * Safety:
 *  - Dry run by default. Nothing is written without `--apply`.
 *  - Only strings that actually contain one of the eight entities are touched,
 *    which is what keeps AES ciphertext and base64 blobs (`=` padding, but
 *    never the literal `&#x3D;`) out of it.
 *  - `_id` and any Buffer/Date/ObjectId value are left alone.
 *
 * Usage:
 *   node scripts/repair-escaped-text.mjs            # report what would change
 *   node scripts/repair-escaped-text.mjs --apply    # write the fixes
 *   node scripts/repair-escaped-text.mjs --apply --collection templates
 */

import mongoose from "mongoose";

/** Exactly the map the old middleware used, inverted. */
const ENTITIES = [
  ["&#x2F;", "/"],
  ["&#x60;", "`"],
  ["&#x3D;", "="],
  ["&#x27;", "'"],
  ["&quot;", '"'],
  ["&lt;", "<"],
  ["&gt;", ">"],
  // `&` last: it was escaped first, so it must be unescaped last, or
  // "&amp;lt;" would decode to "<" instead of "&lt;".
  ["&amp;", "&"],
];

const ESCAPED = /&(?:amp|lt|gt|quot|#x27|#x2F|#x60|#x3D);/;

/**
 * @param {string} value
 * @returns {string}
 */
function unescapeHtml(value) {
  let out = value;
  for (const [entity, char] of ENTITIES) out = out.split(entity).join(char);
  return out;
}

/**
 * Walk a document, decoding only the strings that carry an entity.
 *
 * @param {unknown} value
 * @param {{count: number, samples: string[]}} stats
 * @returns {unknown}
 */
function repair(value, stats) {
  if (typeof value === "string") {
    if (!ESCAPED.test(value)) return value;
    const fixed = unescapeHtml(value);
    if (fixed !== value) {
      stats.count += 1;
      if (stats.samples.length < 3) stats.samples.push(value.slice(0, 80));
    }
    return fixed;
  }

  if (Array.isArray(value)) return value.map((entry) => repair(entry, stats));

  // Only walk plain objects: ObjectId, Date, Binary and friends are values.
  if (value === null || typeof value !== "object") return value;
  if (Object.getPrototypeOf(value) !== Object.prototype) return value;

  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    out[key] = key === "_id" ? entry : repair(entry, stats);
  }
  return out;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const only = process.argv[process.argv.indexOf("--collection") + 1];
  const filterCollection = process.argv.includes("--collection") ? only : null;

  // Same default as src/config/mongoose.js, so the script talks to the same
  // database the app does without needing its own configuration.
  const uri =
    process.env.MONGODB_URI || "mongodb://localhost:27017/leviro-relay";
  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  const collections = await db.listCollections().toArray();

  let totalDocs = 0;
  let totalFields = 0;

  for (const { name } of collections) {
    if (filterCollection && name !== filterCollection) continue;

    const collection = db.collection(name);
    let changedDocs = 0;
    let changedFields = 0;
    const samples = [];

    for await (const doc of collection.find({})) {
      const stats = { count: 0, samples: [] };
      const repaired = repair({ ...doc, _id: undefined }, stats);
      if (stats.count === 0) continue;

      changedDocs += 1;
      changedFields += stats.count;
      if (samples.length < 3) samples.push(...stats.samples);

      if (apply) {
        const { _id: _ignored, ...fields } = repaired;
        await collection.updateOne({ _id: doc._id }, { $set: fields });
      }
    }

    if (changedDocs > 0) {
      totalDocs += changedDocs;
      totalFields += changedFields;
      console.log(
        `${name}: ${changedDocs} document(s), ${changedFields} field(s)`,
      );
      for (const sample of samples) console.log(`    ${sample}`);
    }
  }

  await mongoose.disconnect();

  if (totalDocs === 0) {
    console.log("Nothing to repair.");
    return;
  }
  console.log(
    apply
      ? `\nRepaired ${totalFields} field(s) across ${totalDocs} document(s).`
      : `\n${totalFields} field(s) across ${totalDocs} document(s) would be repaired. Re-run with --apply to write them.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
