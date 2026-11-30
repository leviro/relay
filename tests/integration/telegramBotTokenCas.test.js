import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import mongoose from "mongoose";
import {
  decryptBotToken,
  encryptBotToken,
  looksEncryptedBotToken,
} from "../../src/lib/telegramBotTokenCrypto.js";
import { clearCollections, clearMediaDirs, startMongo } from "./harness.js";

/**
 * Compare-and-set token migration, and backups that must never see a
 * plaintext token.
 *
 * The migration reads a legacy plaintext row and re-encrypts it in place.
 * Two writers can race that read — a second migration, a reconnect, or a
 * backup running in another process — and the loser must never overwrite
 * what the winner stored. The backup archive dumps collections through the
 * driver, bypassing `select: false`, so the migration also has to run
 * before the archive is built, even when no account read has happened yet.
 */

// Synthetic tokens: the real shape, values that were never issued.
const TOKEN_A = "123456789:AAHsyntheticTestTokenValue-NotARealToken";
const TOKEN_B = "987654321:BBHsyntheticSecondTokenValue-NotARealToken";
const TOKEN_C = "555555555:CCHsyntheticThirdTokenValue-NotARealToken";

const BLOCK = 512;

/**
 * Read tar entries back out of an uncompressed tar buffer — the same shape
 * of reader tests/integration/backupArchiveTelegramToken.test.js uses, so
 * this checks the bytes a restore tool would actually see.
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
let migratePlaintextBotToken;
let getActiveToken;
let buildBackupArchive;
let backups;
let uploadedArchives = [];

beforeAll(async () => {
  mongo = await startMongo();

  const { jest } = await import("@jest/globals");
  jest.unstable_mockModule("../../src/services/storage/s3Client.js", () => ({
    uploadObject: async (params) => {
      // The run deletes its temp directory in a `finally`, so the capture
      // has to be synchronous.
      uploadedArchives.push(fs.readFileSync(params.filePath));
      return {
        key: params.key,
        location: `s3://bucket/${params.key}`,
      };
    },
    deleteObject: async () => {},
    listObjects: async () => ({ objects: [] }),
    testConnection: async () => ({ ok: true, detail: "bucket reachable" }),
  }));
  // The schedule lives in Redis, and arming one is not what this file is
  // about — `resyncAllSchedules` has its own reason to exist.
  jest.unstable_mockModule("../../src/queues/backupQueue.js", () => ({
    syncBackupSchedule: async () => ({}),
    removeBackupSchedule: async () => ({}),
    nextRunTimes: async () => [],
  }));

  ({ updateTelegramAccount, migratePlaintextBotToken } = await import(
    "../../src/models/TelegramAccount.js"
  ));
  ({ getActiveToken } = await import("../../src/services/telegramApi.js"));
  ({ buildBackupArchive } = await import(
    "../../src/services/backupArchive.js"
  ));
  backups = await import("../../src/services/backups.js");
}, 120_000);

afterAll(async () => {
  await mongo?.stop();
});

beforeEach(async () => {
  await clearCollections();
  await clearMediaDirs();
  uploadedArchives = [];
});

/** The raw document, exactly as the driver sees it — no Mongoose getters. */
async function rawAccount() {
  return mongoose.connection.db
    .collection("telegramaccounts")
    .findOne({ key: "default" });
}

/** A legacy row, written through the driver the way a pre-encryption install stored it. */
async function insertLegacyPlaintext(token) {
  await mongoose.connection.db.collection("telegramaccounts").insertOne({
    key: "default",
    botToken: token,
    tokenHint: "123456…oken",
    isActive: true,
  });
}

/** An S3 destination, credentials and all. */
async function destination() {
  return backups.createDestination({
    name: "Nightly",
    provider: "s3",
    pathTemplate: "leviro-relay/{{YYYY}}/{{MM}}",
    nameTemplate: "backup-{{YYYY}}{{MM}}{{DD}}.tar.gz",
    credentials: {
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      bucket: "my-backups",
      region: "eu-central-1",
    },
  });
}

describe("compare-and-set token migration", () => {
  test("racing migrations upgrade a legacy row exactly once", async () => {
    await insertLegacyPlaintext(TOKEN_A);

    const results = await Promise.all([
      migratePlaintextBotToken(),
      migratePlaintextBotToken(),
    ]);
    // Exactly one writer won; the loser saw its compare-and-set match
    // nothing and reported nothing to migrate.
    expect(results.sort()).toEqual([0, 1]);

    const raw = await rawAccount();
    expect(raw.botToken).not.toBe(TOKEN_A);
    expect(looksEncryptedBotToken(raw.botToken)).toBe(true);
    expect(decryptBotToken(raw.botToken)).toBe(TOKEN_A);
    // The token still works after migration, with no reconnect.
    expect(await getActiveToken()).toBe(TOKEN_A);
  });

  test("a stale expected value does not overwrite a replaced token", async () => {
    await updateTelegramAccount({
      botToken: TOKEN_B,
      tokenHint: "987654…oken",
      isActive: true,
    });

    // A caller holding a value that was never stored, and one holding a
    // *different* ciphertext of the same token (encryption is randomised,
    // so re-encrypting is not the stored value) — both must lose.
    expect(
      await updateTelegramAccount(
        { botToken: TOKEN_C, tokenHint: "555555…oken", isActive: true },
        { expectedStoredBotToken: TOKEN_A },
      ),
    ).toBeNull();
    expect(
      await updateTelegramAccount(
        { botToken: TOKEN_C, tokenHint: "555555…oken", isActive: true },
        { expectedStoredBotToken: encryptBotToken(TOKEN_B) },
      ),
    ).toBeNull();

    expect(decryptBotToken((await rawAccount()).botToken)).toBe(TOKEN_B);
    expect(await getActiveToken()).toBe(TOKEN_B);
  });

  test("two racing replacements — the loser does not clobber the winner", async () => {
    await updateTelegramAccount({
      botToken: TOKEN_A,
      tokenHint: "123456…oken",
      isActive: true,
    });
    const stored = (await rawAccount()).botToken;
    expect(looksEncryptedBotToken(stored)).toBe(true);

    const results = await Promise.all([
      updateTelegramAccount(
        { botToken: TOKEN_B, tokenHint: "987654…oken", isActive: true },
        { expectedStoredBotToken: stored },
      ),
      updateTelegramAccount(
        { botToken: TOKEN_C, tokenHint: "555555…oken", isActive: true },
        { expectedStoredBotToken: stored },
      ),
    ]);

    // Exactly one replacement applied; the other got `null` back.
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results.filter((result) => result === null)).toHaveLength(1);

    // Whatever won is the whole stored value: the loser's token is nowhere.
    const winner = decryptBotToken((await rawAccount()).botToken);
    expect([TOKEN_B, TOKEN_C]).toContain(winner);
    expect(await getActiveToken()).toBe(winner);
  });

  test("a plain update without an expectation still replaces the token", async () => {
    // An operator reconnect is an explicit replace, not a race: with no
    // expected value the update applies unconditionally, as before.
    await updateTelegramAccount({
      botToken: TOKEN_A,
      tokenHint: "123456…oken",
      isActive: true,
    });
    const replaced = await updateTelegramAccount({
      botToken: TOKEN_B,
      tokenHint: "987654…oken",
      isActive: true,
    });
    expect(replaced).not.toBeNull();
    expect(decryptBotToken((await rawAccount()).botToken)).toBe(TOKEN_B);
    expect(await getActiveToken()).toBe(TOKEN_B);
  });
});

describe("backups before any account access", () => {
  test("an archive built from a legacy plaintext row holds ciphertext only", async () => {
    await insertLegacyPlaintext(TOKEN_A);

    // No getTelegramAccount(), no updateTelegramAccount(), no explicit
    // migration call before this — the archive build itself must migrate.
    const archive = await buildBackupArchive({
      contents: { database: true, gallery: false, uploads: false },
      fileName: "backup-test.tar.gz",
    });
    try {
      const entries = readEntries(
        gunzipSync(await fs.promises.readFile(archive.filePath)),
      );
      const accountEntry = entries.find(
        (entry) => entry.path === "database/telegramaccounts.ndjson",
      );
      expect(accountEntry).toBeDefined();
      expect(accountEntry.body).not.toContain(TOKEN_A);
      expect(accountEntry.body).not.toContain("AAHsynthetic");
      expect(accountEntry.body).toMatch(/[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+/);
      expect(entries.some((entry) => entry.body.includes(TOKEN_A))).toBe(false);
    } finally {
      await archive.cleanup();
    }

    // The stored row was migrated by the archive build, and the token
    // still works — no reconnect, no re-pair.
    const raw = await rawAccount();
    expect(looksEncryptedBotToken(raw.botToken)).toBe(true);
    expect(decryptBotToken(raw.botToken)).toBe(TOKEN_A);
    expect(await getActiveToken()).toBe(TOKEN_A);
  });

  test("a backup run migrates a legacy token before uploading", async () => {
    const dest = await destination();
    await insertLegacyPlaintext(TOKEN_A);

    // No account access before the run: the scheduled/manual backup path
    // must migrate first, exactly as the direct archive build does.
    const run = await backups.runBackup(dest.id, { trigger: "manual" });
    expect(run.status).toBe("success");
    expect(uploadedArchives).toHaveLength(1);

    const entries = readEntries(gunzipSync(uploadedArchives[0]));
    expect(entries.some((entry) => entry.body.includes(TOKEN_A))).toBe(false);
    expect(entries.some((entry) => entry.body.includes("AAHsynthetic"))).toBe(
      false,
    );
    const accountEntry = entries.find(
      (entry) => entry.path === "database/telegramaccounts.ndjson",
    );
    expect(accountEntry).toBeDefined();
    expect(accountEntry.body).toMatch(/[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+/);

    expect(decryptBotToken((await rawAccount()).botToken)).toBe(TOKEN_A);
    expect(await getActiveToken()).toBe(TOKEN_A);
  });
});
