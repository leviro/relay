import { Settings } from "../../src/models/Settings.js";
import { TelegramAccount } from "../../src/models/TelegramAccount.js";
import { TelegramUserSession } from "../../src/models/TelegramUserSession.js";
import { clearCollections, ensureIndexes, startMongo } from "./harness.js";

/**
 * The three singleton documents, created concurrently.
 *
 * `Settings` carries a unique index on `key`, and `getSettings()` used to be a
 * plain read-then-write: `findOne`, and if nothing came back, `create`. Two
 * callers arriving before the document exists both see nothing, both insert,
 * and the loser gets `E11000 duplicate key error`.
 *
 * That is not a theoretical interleaving. `getGalleryLimit` does
 *
 *     Promise.all([getSettings(), getGalleryUsage()])
 *
 * and `getGalleryUsage()` calls `getGalleryQuotaBytes()`, which calls
 * `getSettings()` — so **one request** issues two concurrent calls, and on a
 * fresh installation `GET /api/gallery/storage/limit` fails every time until
 * something else happens to create the document first. The two processes
 * booting together do the same thing across process boundaries.
 *
 * The window is exactly "before the first settings document exists", which is
 * why it survived: a developer's database has had one for months, and so does
 * every environment anybody looked at.
 */

let mongo;

beforeAll(async () => {
  mongo = await startMongo();
  await ensureIndexes(Settings, TelegramAccount, TelegramUserSession);
}, 120_000);

afterAll(async () => {
  await mongo?.stop();
});

beforeEach(async () => {
  await clearCollections();
  // The unique index is what turns the race into an error rather than two
  // documents, so it has to be in place before each attempt.
  await ensureIndexes(Settings, TelegramAccount, TelegramUserSession);
});

describe("creating the singleton under concurrency", () => {
  it("survives many callers arriving at once", async () => {
    const { getSettings } = await import("../../src/models/Settings.js");

    const results = await Promise.all(
      Array.from({ length: 12 }, () => getSettings()),
    );

    for (const settings of results) {
      expect(settings).toBeTruthy();
      expect(settings.key).toBe("default");
    }
    expect(await Settings.countDocuments()).toBe(1);
  });

  /**
   * The exact shape `getGalleryLimit` produces: one call directly, one through
   * the quota lookup, in the same `Promise.all`.
   */
  it("survives the gallery limit's own two concurrent reads", async () => {
    const { getSettings } = await import("../../src/models/Settings.js");
    const { getGalleryUsage } = await import("../../src/services/gallery.js");

    const [settings, usage] = await Promise.all([
      getSettings(),
      getGalleryUsage(),
    ]);

    expect(settings.key).toBe("default");
    expect(usage.usedBytes).toBe(0);
    expect(await Settings.countDocuments()).toBe(1);
  });

  /**
   * The schema's defaults have to survive the change from `create()` to an
   * upsert — Mongoose applies them on insert, but only because
   * `setDefaultsOnInsert` is on by default, and a future option change would
   * quietly produce a settings document that is missing every default.
   */
  it("still applies the schema defaults on first creation", async () => {
    const { getSettings } = await import("../../src/models/Settings.js");

    const settings = await getSettings();

    expect(settings.defaultDelayMinSeconds).toBe(3);
    expect(settings.defaultDelayMaxSeconds).toBe(8);
    expect(settings.waProxy).toEqual({ initialized: false, urlEncrypted: "" });
    expect(settings.workingHours).toBeTruthy();
  });

  it("returns the existing document rather than resetting it", async () => {
    const { getSettings, updateSettings } = await import(
      "../../src/models/Settings.js"
    );
    await updateSettings({ maxGalleryBytes: 12345, defaultDelayMinSeconds: 9 });

    const settings = await getSettings();

    expect(settings.maxGalleryBytes).toBe(12345);
    expect(settings.defaultDelayMinSeconds).toBe(9);
    expect(await Settings.countDocuments()).toBe(1);
  });

  /**
   * `updateSettings` was already an upsert, so it was never the broken half —
   * but it shares the unique index, and a concurrent create from the other
   * side is the same collision.
   */
  it("survives a read and a write racing each other", async () => {
    const { getSettings, updateSettings } = await import(
      "../../src/models/Settings.js"
    );

    const results = await Promise.all([
      getSettings(),
      updateSettings({ maxGalleryBytes: 999 }),
      getSettings(),
      updateSettings({ defaultDelayMaxSeconds: 11 }),
    ]);

    for (const value of results) expect(value).toBeTruthy();
    expect(await Settings.countDocuments()).toBe(1);
  });
});

/**
 * The same shape, twice more.
 *
 * `Settings`, `TelegramAccount` and `TelegramUserSession` are all "one
 * document keyed `default`", all carry a unique index on that key, and all had
 * their own copy of `findOne`-then-`create`. Three copies of one bug is what
 * `getOrCreateSingleton` exists to stop being four.
 *
 * These two matter for a reason the settings one does not: both hold a
 * credential — a bot token and an encrypted MTProto session — so the failure
 * lands on the path that decides whether Telegram can send at all, on exactly
 * the boot where two processes come up together.
 */
describe("the other singletons", () => {
  it("creates the Telegram account document once under concurrency", async () => {
    const { getTelegramAccount } = await import(
      "../../src/models/TelegramAccount.js"
    );

    const results = await Promise.all(
      Array.from({ length: 12 }, () => getTelegramAccount()),
    );

    for (const doc of results) expect(doc.key).toBe("default");
    expect(await TelegramAccount.countDocuments()).toBe(1);
  });

  it("creates the Telegram user session document once under concurrency", async () => {
    const { getTelegramUserSession } = await import(
      "../../src/models/TelegramUserSession.js"
    );

    const results = await Promise.all(
      Array.from({ length: 12 }, () => getTelegramUserSession()),
    );

    for (const doc of results) expect(doc.key).toBe("default");
    expect(await TelegramUserSession.countDocuments()).toBe(1);
  });

  it("keeps what is stored rather than resetting it", async () => {
    const { getTelegramAccount, updateTelegramAccount } = await import(
      "../../src/models/TelegramAccount.js"
    );
    await updateTelegramAccount({ botUsername: "leviro_relay_bot" });

    const [first, second] = await Promise.all([
      getTelegramAccount(),
      getTelegramAccount(),
    ]);

    expect(first.botUsername).toBe("leviro_relay_bot");
    expect(second.botUsername).toBe("leviro_relay_bot");
    expect(await TelegramAccount.countDocuments()).toBe(1);
  });
});
