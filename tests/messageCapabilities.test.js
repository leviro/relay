import {
  isTypeSupported,
  unsupportedReason,
} from "../client/src/lib/messageCapabilities.js";

/**
 * Which message types each destination can carry.
 *
 * The failure these prevent is not a crash — it is a send that quietly
 * delivers less than was composed: an album that arrives as one photo, or a
 * poll that never leaves because the personal account has no way to make one.
 */

const wa = (targetType) => ({ sendPlatforms: "whatsapp", targetType });
const tg = (telegramIdentity) => ({
  sendPlatforms: "telegram",
  telegramIdentity,
});

describe("WhatsApp targets", () => {
  test("a channel refuses documents but takes everything else", () => {
    expect(unsupportedReason("document", wa("channel"))?.key).toBe(
      "compose.unsupportedOnChannel",
    );
    for (const type of ["text", "image", "video", "audio", "album"]) {
      expect(isTypeSupported(type, wa("channel"))).toBe(true);
    }
  });

  test("a status update refuses documents and albums", () => {
    expect(unsupportedReason("document", wa("status"))?.key).toBe(
      "compose.unsupportedOnStatus",
    );
    expect(unsupportedReason("album", wa("status"))?.key).toBe(
      "compose.unsupportedOnStatus",
    );
    expect(isTypeSupported("image", wa("status"))).toBe(true);
  });

  test("an ordinary chat takes every type, documents included", () => {
    for (const type of [
      "text",
      "image",
      "video",
      "audio",
      "document",
      "poll",
    ]) {
      expect(isTypeSupported(type, wa("contact"))).toBe(true);
    }
  });
});

describe("Telegram identities", () => {
  test("the personal account cannot send interactive messages", () => {
    for (const type of ["poll", "buttons", "list"]) {
      expect(unsupportedReason(type, tg("personal"))?.key).toBe(
        "compose.unsupportedTelegramPersonal",
      );
    }
  });

  test("the bot can", () => {
    for (const type of ["poll", "buttons", "list"]) {
      expect(isTypeSupported(type, tg("bot"))).toBe(true);
    }
  });

  test("neither identity sends an album faithfully", () => {
    // The send path posts media one file at a time, so an album would arrive
    // as its first file and the rest would vanish without an error.
    expect(unsupportedReason("album", tg("bot"))?.key).toBe(
      "compose.unsupportedTelegramAlbum",
    );
    expect(unsupportedReason("album", tg("personal"))?.key).toBe(
      "compose.unsupportedTelegramAlbum",
    );
  });

  test("plain media is fine on both", () => {
    for (const identity of ["bot", "personal"]) {
      for (const type of ["text", "image", "video", "audio", "document"]) {
        expect(isTypeSupported(type, tg(identity))).toBe(true);
      }
    }
  });
});

describe("sending to both is the intersection", () => {
  test("a type only WhatsApp supports is refused", () => {
    // Allowing it would half-send: a full album on WhatsApp and a single photo
    // on Telegram, which is the hardest kind of mistake to notice afterwards.
    expect(
      unsupportedReason("album", {
        sendPlatforms: "both",
        telegramIdentity: "bot",
        targetType: "contact",
      })?.key,
    ).toBe("compose.unsupportedTelegramAlbum");
  });

  test("a type only Telegram supports is refused too", () => {
    expect(
      unsupportedReason("document", {
        sendPlatforms: "both",
        telegramIdentity: "bot",
        targetType: "channel",
      })?.key,
    ).toBe("compose.unsupportedOnChannel");
  });

  test("what both support passes", () => {
    expect(
      isTypeSupported("image", {
        sendPlatforms: "both",
        telegramIdentity: "bot",
        targetType: "contact",
      }),
    ).toBe(true);
  });

  test("WhatsApp-only sending ignores Telegram's limits", () => {
    // The album restriction is Telegram's; it must not leak into a send that
    // never touches Telegram.
    expect(isTypeSupported("album", wa("contact"))).toBe(true);
  });

  test("Telegram-only sending ignores WhatsApp's target limits", () => {
    expect(
      isTypeSupported("document", {
        sendPlatforms: "telegram",
        telegramIdentity: "bot",
        targetType: "channel",
      }),
    ).toBe(true);
  });
});
