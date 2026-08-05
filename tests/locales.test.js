import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Catalogue integrity.
 *
 * The translation layer falls back English → key, which is what makes partial
 * coverage safe but also what makes a typo invisible: `t("commmon.save")`
 * renders the dotted path to a user and nothing fails. These tests are the
 * thing that fails instead.
 *
 * They run in the `node` environment like every other suite here, so the
 * catalogues are imported directly (they are plain ESM data modules) and the
 * JSX is read as text rather than executed.
 */

const CLIENT_SRC = path.join(process.cwd(), "client", "src");

/** Every `t("some.key")` / `t(\`some.key\`)` written with a literal key. */
const LITERAL_KEY = /\bt\(\s*["'`]([A-Za-z0-9_.]+)["'`]/g;

/**
 * Keys built from a value at runtime — `t(\`messageType.${type}\`)`. Only the
 * prefix is checkable, so these are verified as "the group exists".
 */
const TEMPLATE_KEY = /\bt\(\s*`([A-Za-z0-9_.]+)\.\$\{/g;

/** CLDR plural categories. Arabic uses all six; English uses two. */
const PLURAL_CATEGORIES = new Set([
  "zero",
  "one",
  "two",
  "few",
  "many",
  "other",
]);

async function jsxFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return jsxFiles(full);
      return /\.jsx?$/.test(entry.name) ? [full] : [];
    }),
  );
  return files.flat();
}

/** Dotted paths of every string leaf, plus every plural-object node. */
function flatten(catalogue, prefix = "") {
  const keys = new Set();
  for (const [name, value] of Object.entries(catalogue)) {
    const dotted = prefix ? `${prefix}.${name}` : name;
    if (typeof value === "string") {
      keys.add(dotted);
    } else if (value && typeof value === "object") {
      // A plural entry ({ one, other, … }) is itself addressable.
      if (typeof value.other === "string") keys.add(dotted);
      for (const nested of flatten(value, dotted)) keys.add(nested);
    }
  }
  return keys;
}

function groups(catalogue, prefix = "") {
  const found = new Set();
  for (const [name, value] of Object.entries(catalogue)) {
    if (!value || typeof value !== "object") continue;
    const dotted = prefix ? `${prefix}.${name}` : name;
    found.add(dotted);
    for (const nested of groups(value, dotted)) found.add(nested);
  }
  return found;
}

describe("locale catalogues", () => {
  let en;
  let ar;
  let sources;

  beforeAll(async () => {
    en = (await import("../client/src/locales/en.js")).default;
    ar = (await import("../client/src/locales/ar.js")).default;
    const files = await jsxFiles(CLIENT_SRC);
    sources = await Promise.all(
      files
        .filter((file) => !file.includes(`${path.sep}locales${path.sep}`))
        .map(async (file) => ({
          file: path.relative(process.cwd(), file),
          text: await readFile(file, "utf8"),
        })),
    );
  });

  test("every literal t() key exists in the English catalogue", () => {
    const known = flatten(en);
    const missing = [];

    for (const { file, text } of sources) {
      for (const match of text.matchAll(LITERAL_KEY)) {
        // A key with no dot is a variable name caught by the regex, not a path.
        if (!match[1].includes(".")) continue;
        if (!known.has(match[1])) missing.push(`${file}: ${match[1]}`);
      }
    }

    expect(missing).toEqual([]);
  });

  test("every interpolated t() key prefix names a real group", () => {
    const known = groups(en);
    const missing = [];

    for (const { file, text } of sources) {
      for (const match of text.matchAll(TEMPLATE_KEY)) {
        if (!known.has(match[1])) missing.push(`${file}: ${match[1]}.*`);
      }
    }

    expect(missing).toEqual([]);
  });

  test("the Arabic catalogue has no keys English does not", () => {
    // The reverse is allowed on purpose — an untranslated key falls back to
    // English — but an Arabic-only key is dead weight nothing can ever read.
    //
    // Plural *categories* are the exception: Arabic has six where English has
    // two, so `contacts.subscribers.few` existing only in Arabic is the whole
    // point of routing plurals through Intl.PluralRules. Only the entry they
    // hang off has to exist on both sides.
    const english = flatten(en);
    const stale = [...flatten(ar)].filter((key) => {
      if (english.has(key)) return false;
      const category = key.slice(key.lastIndexOf(".") + 1);
      if (!PLURAL_CATEGORIES.has(category)) return true;
      return !english.has(key.slice(0, key.lastIndexOf(".")));
    });

    expect(stale).toEqual([]);
  });

  test("Arabic plural entries cover the categories Arabic actually selects", () => {
    // `pluralize()` falls back to `other`, so a missing category renders
    // something grammatical rather than nothing — but "2 رسالة" instead of
    // "رسالتان" is exactly the wrong-in-Arabic output the plural layer exists
    // to prevent. Counts 0–11 and 100 reach all six categories.
    const rules = new Intl.PluralRules("ar-EG");
    const needed = new Set(
      [0, 1, 2, 3, 10, 11, 100].map((count) => rules.select(count)),
    );

    const gaps = [];
    const walk = (node, prefix) => {
      for (const [name, value] of Object.entries(node)) {
        if (!value || typeof value !== "object") continue;
        const dotted = prefix ? `${prefix}.${name}` : name;
        if (typeof value.other === "string") {
          for (const category of needed) {
            if (typeof value[category] !== "string") {
              gaps.push(`${dotted}.${category}`);
            }
          }
        } else {
          walk(value, dotted);
        }
      }
    };
    walk(ar, "");

    expect(gaps).toEqual([]);
  });

  test("shared keys agree about their placeholders", () => {
    const placeholders = (value) =>
      [...String(value).matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

    const read = (catalogue, key) =>
      key.split(".").reduce((node, part) => node?.[part], catalogue);

    const mismatched = [];
    for (const key of flatten(ar)) {
      const source = read(en, key);
      const target = read(ar, key);
      if (typeof source !== "string" || typeof target !== "string") continue;
      // `{count}` is supplied to every plural form, so a form that does not
      // spell out the number ("مرة واحدة") is correct, not a mismatch.
      const missing = placeholders(source).filter(
        (name) => name !== "count" && !placeholders(target).includes(name),
      );
      if (missing.length > 0) mismatched.push(`${key}: missing ${missing}`);
    }

    expect(mismatched).toEqual([]);
  });
});
