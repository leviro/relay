import { readFileSync } from "node:fs";
import { glob } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Two layout traps that cost a page-wide horizontal scrollbar each, and are
 * invisible in review because the markup looks completely ordinary.
 *
 * They are pinned here rather than left to a browser check because neither is
 * something a reader would think to question — both were found by measuring,
 * not by reading.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(here, "../client/src");

/** Yield every `className="…"` string literal in the SPA. */
function* classNames(source) {
  const pattern = /className=(?:"([^"]*)"|\{`([^`]*)`\})/g;
  let match = pattern.exec(source);
  while (match) {
    yield match[1] ?? match[2] ?? "";
    match = pattern.exec(source);
  }
}

async function jsxFiles() {
  const found = [];
  for await (const entry of glob("**/*.jsx", { cwd: clientDir })) {
    found.push(path.join(clientDir, entry));
  }
  return found.sort();
}

let files;

beforeAll(async () => {
  files = [];
  for (const file of await jsxFiles()) {
    files.push({
      name: path.relative(clientDir, file),
      source: readFileSync(file, "utf8"),
    });
  }
});

test("the sweep actually reads the client", () => {
  // A parser bug that matched nothing would make every assertion below pass.
  expect(files.length).toBeGreaterThan(30);
});

test("a full-width daisyUI menu also declares flex-nowrap", () => {
  // `.menu` is `flex-flow: column wrap`. A wrapping column's single flex line
  // takes the width of its *widest* item, so one long entry makes the whole
  // list wider than its container — and no `min-w-0` or `truncate` underneath
  // can resolve against a box that is already too big. `flex-nowrap` restores
  // one line whose cross size is the container's, which is the only thing that
  // makes those clamps work.
  const offenders = [];
  for (const { name, source } of files) {
    for (const value of classNames(source)) {
      const classes = value.split(/\s+/);
      if (!classes.includes("menu") || !classes.includes("w-full")) continue;
      if (classes.includes("flex-nowrap")) continue;
      offenders.push(`${name}: ${value}`);
    }
  }
  expect(offenders).toEqual([]);
});

test("no table opts out of its horizontal scroll container", () => {
  // `containerClassName="overflow-visible"` predates `ActionMenu` portalling to
  // `document.body`; it was there so a row menu would not be clipped. What it
  // actually does now is let a wide table push the entire page sideways.
  const offenders = files
    .filter(({ source }) =>
      source.includes('containerClassName="overflow-visible"'),
    )
    .map(({ name }) => name);

  expect(offenders).toEqual([]);
});
