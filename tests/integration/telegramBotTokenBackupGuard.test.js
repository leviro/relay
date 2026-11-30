import mongoose from "mongoose";
import { clearCollections, startMongo } from "./harness.js";

/**
 * Fail-closed backup guard: if the plaintext-token migration cannot run,
 * the archive must be refused rather than written with a live token in it.
 *
 * The migration is doubled to a no-op here — the way a broken encryption
 * secret would make the real one fail — so this file never imports the real
 * TelegramAccount model at all: the row is written and read back through
 * the driver only.
 */

// A synthetic token: the real shape, a value that was never issued.
const TOKEN = "123456789:AAHsyntheticTestTokenValue-NotARealToken";

let mongo;
let buildBackupArchive;

beforeAll(async () => {
  mongo = await startMongo();

  const { jest } = await import("@jest/globals");
  jest.unstable_mockModule("../../src/models/TelegramAccount.js", () => ({
    migratePlaintextBotToken: async () => 0,
  }));

  ({ buildBackupArchive } = await import(
    "../../src/services/backupArchive.js"
  ));
}, 120_000);

afterAll(async () => {
  await mongo?.stop();
});

beforeEach(async () => {
  await clearCollections();
});

test("a backup is refused when the token migration cannot run", async () => {
  // A legacy row, written through the driver the way a pre-encryption
  // install stored it.
  await mongoose.connection.db.collection("telegramaccounts").insertOne({
    key: "default",
    botToken: TOKEN,
    tokenHint: "123456…oken",
    isActive: true,
  });

  await expect(
    buildBackupArchive({
      contents: { database: true, gallery: false, uploads: false },
      fileName: "backup-test.tar.gz",
    }),
  ).rejects.toThrow(/Refusing to build a backup archive/);

  // The row is untouched — nothing was migrated, and nothing was
  // archived either.
  const raw = await mongoose.connection.db
    .collection("telegramaccounts")
    .findOne({ key: "default" });
  expect(raw.botToken).toBe(TOKEN);
});
