#!/usr/bin/env node
/**
 * A ratchet on how complicated a file is allowed to get.
 *
 * The audit that prompted this counted 73 complexity violations, 42
 * over-long functions and a 2,795-line service, and its own recommendation was
 * not to rewrite them — it was to stop them getting worse and bring them down
 * over time. That needs a number in CI, because "we'll refactor it later" has
 * never once held a file's size down.
 *
 * So: a baseline of the current numbers, checked in, and a build that fails
 * when a file exceeds its own recorded figure. A file may improve freely — and
 * `--update` re-records it lower, which is the ratchet tightening. A file may
 * not get worse without somebody deliberately raising its budget in a diff a
 * reviewer can see.
 *
 * **These are proxies, deliberately.** Real cyclomatic complexity needs a
 * parser, and adding one — plus keeping it in step with the JSX and the syntax
 * the project uses — costs more than the measurement is worth. Counting
 * branch keywords and non-comment lines correlates well enough to catch "this
 * file grew another 300 lines and twelve nested conditionals", which is the
 * only thing this is for. It is a smoke alarm, not a thermometer.
 *
 * Usage:
 *   node scripts/complexity-budget.mjs            # check, exit 1 on a regression
 *   node scripts/complexity-budget.mjs --update   # re-record the baseline
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = path.join(ROOT, "complexity-budget.json");

/** Where the ratchet applies. Tests are excluded: a thorough test file is long on purpose. */
const ROOTS = ["src", "client/src"];
const EXTENSIONS = new Set([".js", ".jsx", ".mjs"]);

/**
 * Only files above this are tracked, so the baseline stays a list of the
 * places worth watching rather than every module in the repository.
 */
const TRACK_ABOVE_LINES = 300;

/** Branch-introducing constructs. `case` counts, `default` does not. */
const BRANCHES =
  /\b(if|for|while|case|catch)\b|&&|\|\||\?\?|(?<![?a-zA-Z0-9_])\?(?!\.)/g;

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return EXTENSIONS.has(path.extname(entry.name)) ? [full] : [];
  });
}

/**
 * Lines that are neither blank nor a comment, and a branch count.
 *
 * Strings and comments are stripped first — a URL in a comment or a `||` in a
 * string is not a branch, and a file heavy with prose would otherwise look
 * complicated for explaining itself well.
 *
 * @param {string} source
 * @returns {{lines: number, branches: number}}
 */
export function measure(source) {
  const withoutComments = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
  const code = withoutComments
    .replace(/`(?:\\[\s\S]|[^`\\])*`/g, "``")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");

  return {
    lines: code.split("\n").filter((line) => line.trim().length > 0).length,
    branches: (code.match(BRANCHES) ?? []).length,
  };
}

/** @returns {Record<string, {lines: number, branches: number}>} */
function measureRepository() {
  const measured = {};
  for (const root of ROOTS) {
    const dir = path.join(ROOT, root);
    if (!fs.existsSync(dir)) continue;
    for (const file of walk(dir)) {
      const relative = path.relative(ROOT, file).split(path.sep).join("/");
      const result = measure(fs.readFileSync(file, "utf8"));
      if (result.lines >= TRACK_ABOVE_LINES) measured[relative] = result;
    }
  }
  return Object.fromEntries(
    Object.entries(measured).sort(([a], [b]) => a.localeCompare(b)),
  );
}

function loadBaseline() {
  try {
    return JSON.parse(fs.readFileSync(BASELINE, "utf8"));
  } catch {
    return {};
  }
}

const current = measureRepository();

if (process.argv.includes("--update")) {
  fs.writeFileSync(BASELINE, `${JSON.stringify(current, null, 2)}\n`);
  console.log(
    `Recorded ${Object.keys(current).length} files in ${path.basename(BASELINE)}.`,
  );
  process.exit(0);
}

const baseline = loadBaseline();
const regressions = [];
const improvements = [];

for (const [file, now] of Object.entries(current)) {
  const before = baseline[file];
  if (!before) {
    // A newly-tracked file is only a failure if it arrives already large;
    // otherwise the ratchet would block every legitimate new module.
    regressions.push(
      `${file} is new and already over the tracking threshold ` +
        `(${now.lines} lines, ${now.branches} branches). ` +
        "Split it, or run --update to accept it as a baseline.",
    );
    continue;
  }
  if (now.lines > before.lines) {
    regressions.push(
      `${file} grew to ${now.lines} lines (budget ${before.lines})`,
    );
  }
  if (now.branches > before.branches) {
    regressions.push(
      `${file} grew to ${now.branches} branches (budget ${before.branches})`,
    );
  }
  if (now.lines < before.lines || now.branches < before.branches) {
    improvements.push(
      `${file}: ${before.lines}→${now.lines} lines, ` +
        `${before.branches}→${now.branches} branches`,
    );
  }
}

if (improvements.length > 0) {
  console.log("Improved (run --update to lock these in):");
  for (const line of improvements) console.log(`  ${line}`);
}

if (regressions.length > 0) {
  console.error("\nComplexity budget exceeded:");
  for (const line of regressions) console.error(`  ${line}`);
  console.error(
    "\nThese files are already on the audit's list. Extract the new logic " +
      "into a module of its own rather than adding to them — or, if the " +
      "growth is genuinely the simplest option, run " +
      "`node scripts/complexity-budget.mjs --update` so the increase is " +
      "visible in the diff.",
  );
  process.exit(1);
}

console.log(
  `Complexity budget: ${Object.keys(current).length} tracked files, all within budget.`,
);
