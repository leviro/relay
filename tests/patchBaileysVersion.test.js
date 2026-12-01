/**
 * The postinstall step writes the live WhatsApp Web version into Baileys'
 * bundled default, so a fallback never announces a version WhatsApp refuses
 * with 405. It must never fail an install.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from "@jest/globals";
import {
  parseRevision,
  patchBaileysVersion,
} from "../scripts/patch-baileys-version.mjs";

let root;

beforeEach(async () => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  root = await mkdtemp(join(tmpdir(), "baileys-"));
  await mkdir(join(root, "lib/Defaults"), { recursive: true });
  await mkdir(join(root, "lib/Utils"), { recursive: true });
});

afterEach(async () => {
  jest.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

async function bundle(revision) {
  await writeFile(
    join(root, "lib/Defaults/index.js"),
    `const version = [2, 3000, ${revision}];\n`,
  );
  await writeFile(
    join(root, "lib/Utils/generics.js"),
    `const baileysVersion = [2, 3000, ${revision}];\n`,
  );
}

const read = (file) => readFile(join(root, file), "utf8");

describe("patch-baileys-version", () => {
  test("writes the live version into both literals", async () => {
    await bundle(1043857760);
    await patchBaileysVersion({ root, fetchVersion: async () => 1056653580 });

    expect(await read("lib/Defaults/index.js")).toContain(
      "[2, 3000, 1056653580]",
    );
    expect(await read("lib/Utils/generics.js")).toContain(
      "[2, 3000, 1056653580]",
    );
  });

  test("keeps a newer bundled version", async () => {
    await bundle(1056653580);
    await patchBaileysVersion({ root, fetchVersion: async () => 1043857760 });

    expect(await read("lib/Defaults/index.js")).toContain(
      "[2, 3000, 1056653580]",
    );
  });

  test("a failed fetch leaves Baileys alone and does not throw", async () => {
    await bundle(1043857760);
    await expect(
      patchBaileysVersion({
        root,
        fetchVersion: async () => {
          throw new Error("offline");
        },
      }),
    ).resolves.toBeUndefined();

    expect(await read("lib/Defaults/index.js")).toContain(
      "[2, 3000, 1043857760]",
    );
  });

  test("reads client_revision out of sw.js", () => {
    expect(
      parseRevision('JSON.parse("{\\"client_revision\\":1056653580}")'),
    ).toBe(1056653580);
    expect(() => parseRevision("nothing")).toThrow("client_revision");
  });
});
