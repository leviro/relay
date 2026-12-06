import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import argon2 from "argon2";
import { downloadPlaintextContent } from "baileys";

assert.equal(process.arch, "x64");
assert.equal(process.versions.node.split(".")[0], "24");

const password = "Leviro Relay runtime smoke check";
const digest = await argon2.hash(password, { type: argon2.argon2id });
assert.ok(
  await argon2.verify(digest, password),
  "Argon2id verification failed",
);
assert.equal(
  typeof downloadPlaintextContent,
  "function",
  "Missing Baileys patch",
);

for (const file of ["public/app/index.html", "public/css/output.css"]) {
  assert.ok(
    (await stat(new URL(`../${file}`, import.meta.url))).size,
    `Empty ${file}`,
  );
}

console.log(
  `Validated Relay's production frontend, Argon2id and Baileys patch on ${process.platform} ${process.arch} (Node ${process.versions.node}).`,
);
