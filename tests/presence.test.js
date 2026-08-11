import { isPresenceFresh, telegramPresence } from "../src/lib/presence.js";

/**
 * Presence is the one field in the preview that makes a claim about a person,
 * so these tests are about what the app is allowed to *say* rather than about
 * formatting. The failure this guards against is a header confidently
 * reporting "online" for someone who is not, which no operator could tell from
 * a true one.
 */

describe("telegramPresence", () => {
  test("maps every UserStatus Telegram defines", () => {
    expect(telegramPresence({ className: "UserStatusOnline" })).toEqual({
      presence: "online",
      seenAt: null,
    });
    expect(telegramPresence({ className: "UserStatusRecently" })).toEqual({
      presence: "recently",
      seenAt: null,
    });
    expect(telegramPresence({ className: "UserStatusLastWeek" })).toEqual({
      presence: "withinWeek",
      seenAt: null,
    });
    expect(telegramPresence({ className: "UserStatusLastMonth" })).toEqual({
      presence: "withinMonth",
      seenAt: null,
    });
  });

  test("reads wasOnline as Unix seconds", () => {
    const result = telegramPresence({
      className: "UserStatusOffline",
      wasOnline: 1_700_000_000,
    });
    expect(result.presence).toBe("offline");
    expect(result.seenAt.toISOString()).toBe("2023-11-14T22:13:20.000Z");
  });

  test("an offline status with no timestamp yields no timestamp", () => {
    // Telegram withholds the exact time unless the account shares it. Inventing
    // one — "now", say — would put a precise lie in the header.
    expect(
      telegramPresence({ className: "UserStatusOffline", wasOnline: 0 }),
    ).toEqual({ presence: "offline", seenAt: null });
  });

  test("returns null when Telegram itself does not know", () => {
    // userStatusEmpty is what a bot's status always is, and what a user who
    // hides their last seen from us looks like.
    expect(telegramPresence({ className: "UserStatusEmpty" })).toBeNull();
    expect(telegramPresence(null)).toBeNull();
    expect(telegramPresence({})).toBeNull();
  });

  test("accepts the serialized `_` form as well as a class instance", () => {
    expect(telegramPresence({ _: "UserStatusOnline" })?.presence).toBe(
      "online",
    );
  });
});

describe("isPresenceFresh", () => {
  const TTL = 2 * 60 * 1000;
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);

  test("a recent online reading is shown", () => {
    expect(
      isPresenceFresh(
        { presence: "online", presenceAt: new Date(now - 30_000) },
        TTL,
        now,
      ),
    ).toBe(true);
  });

  test("a stale online reading is not", () => {
    // The whole point: a preview left open for an hour must not still claim
    // the recipient is there.
    expect(
      isPresenceFresh(
        { presence: "online", presenceAt: new Date(now - 60 * 60 * 1000) },
        TTL,
        now,
      ),
    ).toBe(false);
  });

  test("the fuzzy states describe a window, so they age gracefully", () => {
    for (const presence of ["recently", "withinWeek", "withinMonth"]) {
      expect(
        isPresenceFresh(
          { presence, presenceAt: new Date(now - 60 * 60 * 1000) },
          TTL,
          now,
        ),
      ).toBe(true);
    }
  });

  test("no presence is never fresh", () => {
    expect(isPresenceFresh({}, TTL, now)).toBe(false);
    expect(isPresenceFresh({ presence: "online" }, TTL, now)).toBe(false);
  });
});
