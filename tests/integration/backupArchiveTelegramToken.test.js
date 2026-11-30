import fsp from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { buildBackupArchive } from "../../src/services/backupArchive.js";
import { clearCollections, startMongo } from "./harness.js";

/**
 * The archive dumps collections through the MongoDB driver
 * (`mongoose.connection.db` + `collection.find({})` in
 * src/services/backupArchive.js), which bypasses Mongoose `select: false`
 * entirely. That is why encrypting the token at rest matters here too: what
 * lands in the archive is whatever is stored, so a plaintext token would be
 * archived in plaintext. This test reads the archive a restore tool would
 * see and checks the token in it is ciphertext, not the live token.
 */

// A synthetic token: the real shape, a value that was never issued.
const TOKEN = "123456789:AAHsyntheticTestTokenValue-NotARealToken";

const BLOCK = 512;

/**
 * Read tar entries back out of an uncompressed tar buffer — the same shape
 * of reader tests/backups.test.js uses for the tar writer, so this checks
 * the bytes a restore tool would actually see.
 *
 * @param {Buffer} buffer
 * @returns {{path: string, body: string}[]}
 */
function readEntries(buffer) {
  const entries = [];
  let offset = 0;
  while (offset + BLOCK <= buffer.length) {
    const block = buffer.subarray(offset, offset + BLOCK);
    if (block.every((byte) => byte === 0)) break;
    const readField = (start, length) =>
      block
        .subarray(start, start + length)
        .toString("utf8")
        .split("\0")[0];
    const name = readField(0, 100);
    const prefix = readField(345, 155);
    const size = parseInt(readField(124, 12).trim() || "0", 8);
    entries.push({
      path: prefix ? `${prefix}/${name}` : name,
      body: buffer
        .subarray(offset + BLOCK, offset + BLOCK + size)
        .toString("utf8"),
    });
    offset += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
  }
  return entries;
}

let mongo;
let updateTelegramAccount;

beforeAll(async () => {
  mongo = await startMongo();
  ({ updateTelegramAccount } = await import(
    "../../src/models/TelegramAccount.js"
  ));
}, 120_000);

afterAll(async () => {
  await mongo?.stop();
});

beforeEach(async () => {
  await clearCollections();
});

test("a backup archive holds the Telegram token as ciphertext, not plaintext", async () => {
  await updateTelegramAccount({
    botToken: TOKEN,
    tokenHint: "123456…oken",
    botId: 123456789,
    botUsername: "test_bot",
    botName: "Test Bot",
    isActive: true,
  });

  const archive = await buildBackupArchive({
    contents: { database: true, gallery: false, uploads: false },
    fileName: "backup-test.tar.gz",
  });
  try {
    const entries = readEntries(
      gunzipSync(await fsp.readFile(archive.filePath)),
    );
    const accountEntry = entries.find(
      (entry) => entry.path === "database/telegramaccounts.ndjson",
    );
    expect(accountEntry).toBeDefined();
    expect(accountEntry.body).not.toContain(TOKEN);
    expect(accountEntry.body).not.toContain("AAHsynthetic");
    // The stored value is there, in the `iv:authTag:ciphertext` hex shape
    // secretCrypto produces — the archive carries ciphertext, and the
    // plaintext token is nowhere in it.
    expect(accountEntry.body).toMatch(/[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+/);
    expect(entries.some((entry) => entry.body.includes(TOKEN))).toBe(false);
  } finally {
    await archive.cleanup();
  }
});
