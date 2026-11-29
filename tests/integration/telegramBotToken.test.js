import mongoose from "mongoose";
import { toTelegramAccountDto } from "../../src/dto/telegram.js";
import {
  decryptBotToken,
  encryptBotToken,
  looksEncryptedBotToken,
} from "../../src/lib/telegramBotTokenCrypto.js";
import { clearCollections, startMongo } from "./harness.js";

// A synthetic token: the real shape, a value that was never issued.
const TOKEN = "123456789:AAHsyntheticTestTokenValue-NotARealToken";

let mongo;
let TelegramAccount;
let getTelegramAccount;
let updateTelegramAccount;
let migratePlaintextBotToken;
let decryptStoredBotToken;
let getActiveToken;

beforeAll(async () => {
  mongo = await startMongo();

  ({
    TelegramAccount,
    getTelegramAccount,
    updateTelegramAccount,
    migratePlaintextBotToken,
    decryptStoredBotToken,
  } = await import("../../src/models/TelegramAccount.js"));
  ({ getActiveToken } = await import("../../src/services/telegramApi.js"));
}, 120_000);

afterAll(async () => {
  await mongo?.stop();
});

beforeEach(async () => {
  await clearCollections();
});

/** The raw document, exactly as the driver sees it — no Mongoose getters. */
async function rawAccount() {
  return mongoose.connection.db
    .collection("telegramaccounts")
    .findOne({ key: "default" });
}

describe("Telegram bot token at rest", () => {
  test("creates the singleton on first access", async () => {
    const first = await getTelegramAccount();
    expect(first.key).toBe("default");
    expect(first.botToken ?? null).toBeNull();
    expect(first.isActive).toBe(false);
    const second = await getTelegramAccount();
    expect(String(second._id)).toBe(String(first._id));
    expect(await TelegramAccount.countDocuments({})).toBe(1);
  });

  test("a legacy plaintext token is migrated to ciphertext in place", async () => {
    // Written through the driver, the way a pre-encryption install stored it.
    await mongoose.connection.db.collection("telegramaccounts").insertOne({
      key: "default",
      botToken: TOKEN,
      tokenHint: "123456…oken",
      botId: 123456789,
      botUsername: "test_bot",
      isActive: true,
    });

    // A plain read observes the plaintext and migrates it — no reconnect,
    // and no explicit migration call needed. The document returned by this
    // read still carries the value it was loaded with; the stored row is
    // what changed, so that is what is asserted.
    await getTelegramAccount();

    const raw = await rawAccount();
    expect(raw.botToken).not.toBe(TOKEN);
    expect(raw.botToken).not.toContain("AAHsynthetic");
    expect(looksEncryptedBotToken(raw.botToken)).toBe(true);
    expect(decryptBotToken(raw.botToken)).toBe(TOKEN);

    // The token still works after migration, with no reconnect.
    expect(await getActiveToken()).toBe(TOKEN);
  });

  test("migratePlaintextBotToken upgrades a legacy row when called directly", async () => {
    await mongoose.connection.db.collection("telegramaccounts").insertOne({
      key: "default",
      botToken: TOKEN,
      tokenHint: "123456…oken",
      isActive: true,
    });

    expect(await migratePlaintextBotToken()).toBe(1);
    expect(looksEncryptedBotToken((await rawAccount()).botToken)).toBe(true);
    // Already migrated: a second call is a no-op.
    expect(await migratePlaintextBotToken()).toBe(0);
  });

  test("a token written through the model is stored as ciphertext", async () => {
    await updateTelegramAccount({
      botToken: TOKEN,
      tokenHint: "123456…oken",
      botId: 123456789,
      botUsername: "test_bot",
      botName: "Test Bot",
      isActive: true,
    });

    const raw = await rawAccount();
    expect(raw.botToken).not.toBe(TOKEN);
    expect(raw.botToken).not.toContain("AAHsynthetic");
    expect(looksEncryptedBotToken(raw.botToken)).toBe(true);

    // select: false — an ordinary query never loads the token at all.
    const plain = await TelegramAccount.findOne({ key: "default" }).lean();
    expect(plain.botToken).toBeUndefined();

    // getTelegramAccount loads it explicitly, still as ciphertext.
    const account = await getTelegramAccount();
    expect(account.botToken).toBe(raw.botToken);
    expect(decryptStoredBotToken(account)).toBe(TOKEN);
    expect(await getActiveToken()).toBe(TOKEN);
  });

  test("an already-ciphertext value is not encrypted twice", async () => {
    const stored = encryptBotToken(TOKEN);
    await updateTelegramAccount({
      botToken: stored,
      tokenHint: "123456…oken",
      isActive: true,
    });
    expect((await rawAccount()).botToken).toBe(stored);
    expect(await getActiveToken()).toBe(TOKEN);
  });

  test("disconnect clears the token", async () => {
    await updateTelegramAccount({
      botToken: TOKEN,
      tokenHint: "123456…oken",
      isActive: true,
    });
    await updateTelegramAccount({
      botToken: null,
      tokenHint: null,
      isActive: false,
    });
    expect((await rawAccount()).botToken).toBeNull();
    expect(await getActiveToken()).toBeNull();
  });

  test("the DTO carries only the hint, never the token", async () => {
    await updateTelegramAccount({
      botToken: TOKEN,
      tokenHint: "123456…oken",
      botId: 123456789,
      botUsername: "test_bot",
      botName: "Test Bot",
      isActive: true,
    });
    // Loaded with +botToken, so the ciphertext is on the document the DTO
    // sees — the mapper must still not carry it, in either form.
    const account = await getTelegramAccount();
    const stored = account.botToken;
    expect(looksEncryptedBotToken(stored)).toBe(true);
    const dto = toTelegramAccountDto(account);
    expect(dto).not.toHaveProperty("botToken");
    expect(JSON.stringify(dto)).not.toContain("AAHsynthetic");
    expect(JSON.stringify(dto)).not.toContain(TOKEN);
    expect(JSON.stringify(dto)).not.toContain(stored);
    expect(dto.tokenHint).toBe("123456…oken");
    expect(dto.configured).toBe(true);
  });
});
