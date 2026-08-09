import { readFileSync } from "node:fs";
import { glob } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Every text field says what it is.
 *
 * Android's autofill service offers whatever it can when a field gives it no
 * hint: focusing "Group Name" raised the keyboard's password/credit-card/
 * address strip, which is both noise and an invitation to paste a credential
 * into a group name. `autocomplete` is the only signal a web page has, so
 * every input carries one — a real token where the field is genuinely that
 * thing (the login form), and `off` everywhere else.
 *
 * A checkbox, radio, file or range input has nothing to fill, so they are
 * exempt.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(here, "../client/src");

const EXEMPT_TYPES = ["checkbox", "radio", "file", "range", "hidden"];

/**
 * Yield each `<input …>` tag. Written by hand rather than with a regex because
 * a JSX attribute can contain `>` — `onChange={(e) => …}` — and a lazy
 * `<input[^>]*>` stops there, which is how the first attempt at this sweep
 * managed to add a second `autoComplete` to the login form.
 *
 * @param {string} source
 */
function* inputTags(source) {
  let index = 0;
  while (true) {
    index = source.indexOf("<input", index);
    if (index < 0) return;
    let cursor = index + "<input".length;
    let depth = 0;
    while (cursor < source.length) {
      const char = source[cursor];
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      else if (char === ">" && depth === 0) break;
      cursor += 1;
    }
    yield { tag: source.slice(index, cursor + 1), offset: index };
    index = cursor + 1;
  }
}

async function jsxFiles() {
  const found = [];
  for await (const entry of glob("**/*.jsx", { cwd: clientDir })) {
    found.push(path.join(clientDir, entry));
  }
  return found.sort();
}

let inputs;

beforeAll(async () => {
  inputs = [];
  for (const file of await jsxFiles()) {
    const source = readFileSync(file, "utf8");
    for (const { tag, offset } of inputTags(source)) {
      inputs.push({
        file: path.relative(clientDir, file),
        line: source.slice(0, offset).split("\n").length,
        tag,
      });
    }
  }
});

test("the sweep actually found the inputs", () => {
  // A parser bug that matched nothing would make every assertion below pass.
  expect(inputs.length).toBeGreaterThan(50);
});

test("every fillable input declares an autocomplete hint", () => {
  const missing = inputs
    .filter(
      (input) =>
        !EXEMPT_TYPES.some((type) => input.tag.includes(`type="${type}"`)) &&
        !input.tag.includes("autoComplete="),
    )
    .map((input) => `${input.file}:${input.line}`);

  expect(missing).toEqual([]);
});

test("no input declares it twice", () => {
  const duplicated = inputs
    .filter((input) => input.tag.split("autoComplete=").length > 2)
    .map((input) => `${input.file}:${input.line}`);

  expect(duplicated).toEqual([]);
});

test("only the login form asks the browser for a credential", () => {
  // A bot token or an S3 secret in a masked field is not a website password:
  // offering to save it puts it in the browser's credential store under this
  // origin, and offering to fill it there is worse.
  const credentialFields = inputs
    .filter((input) =>
      /autoComplete="(username|current-password|new-password)"/.test(input.tag),
    )
    .map((input) => input.file);

  expect([...new Set(credentialFields)].sort()).toEqual([
    "components/PasswordGate.jsx",
    "pages/Login.jsx",
  ]);
});
