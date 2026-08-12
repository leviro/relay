import { jest } from "@jest/globals";

/**
 * What a compose request is asking for, and whether it can be done.
 *
 * These rules used to be inline in a 457-line handler at a cyclomatic
 * complexity of 110, tangled with uploads, a queue and a socket — so none of
 * them could be checked without all of them. They are pure functions of the
 * request now, and this is the first time any of them has had a test.
 */

const cleanupFiles = jest.fn();
jest.unstable_mockModule("../src/lib/fileCleanup.js", () => ({
  cleanupFiles,
  cleanupFile: jest.fn(),
}));

const {
  contentRefusal,
  isLocalGroupTarget,
  isTrue,
  planDestinations,
  recurrenceRefusal,
  telegramRefusal,
} = await import("../src/services/compose/composePlan.js");
const { createMediaClaim } = await import(
  "../src/services/compose/mediaClaim.js"
);

beforeEach(() => cleanupFiles.mockClear());

describe("which route a request takes", () => {
  test("the default is one WhatsApp target", () => {
    expect(planDestinations({ targetType: "contact" })).toMatchObject({
      wantsWhatsApp: true,
      wantsTelegram: false,
      route: "single",
    });
  });

  test("a label is always a campaign", () => {
    expect(planDestinations({ targetType: "label" }).route).toBe("label");
  });

  test("a local group is a campaign; a WhatsApp contact group is not", () => {
    // The `lg_` prefix is the whole distinction, and it is easy to lose.
    expect(isLocalGroupTarget("contact_group", "lg_42")).toBe(true);
    expect(isLocalGroupTarget("contact_group", "12345@g.us")).toBe(false);
  });

  test("Telegram is an independent destination, not a mirror", () => {
    // "both" still takes the WhatsApp route; the Telegram half rides along.
    const both = planDestinations({
      sendPlatforms: "both",
      targetType: "label",
    });
    expect(both).toMatchObject({
      wantsWhatsApp: true,
      wantsTelegram: true,
      route: "label",
    });

    const only = planDestinations({ sendPlatforms: "telegram" });
    expect(only).toMatchObject({ wantsWhatsApp: false, route: "telegram" });
  });

  test("the identity travels with the request", () => {
    expect(planDestinations({ telegramIdentity: "personal" }).identity).toBe(
      "personal",
    );
    expect(planDestinations({}).identity).toBe("bot");
  });

  test("a multipart form's booleans arrive as strings", () => {
    expect(isTrue("true")).toBe(true);
    expect(isTrue(true)).toBe(true);
    expect(isTrue("false")).toBe(false);
    expect(isTrue(undefined)).toBe(false);
  });
});

describe("what Telegram cannot do", () => {
  const base = { wantsTelegram: true, identity: "bot", telegramChatId: "-100" };

  test("nothing is refused when Telegram is not a destination", () => {
    expect(
      telegramRefusal({ wantsTelegram: false, messageType: "album" }),
    ).toBeNull();
  });

  test("a chat has to be picked", () => {
    expect(
      telegramRefusal({ ...base, telegramChatId: "", messageType: "text" }),
    ).toMatch(/Select a Telegram chat/);
  });

  test("albums and recurrence are refused for either identity", () => {
    expect(telegramRefusal({ ...base, messageType: "album" })).toMatch(
      /Albums are not supported/,
    );
    expect(
      telegramRefusal({ ...base, messageType: "text", recurrence: "daily" }),
    ).toMatch(/Recurring schedules/);
  });

  test("the personal account cannot send what only the Bot API has", () => {
    // MTProto has no equivalent of a voice note, a poll or a keyboard.
    const personal = { ...base, identity: "personal" };
    expect(telegramRefusal({ ...personal, messageType: "audio" })).toMatch(
      /personal account/,
    );
    expect(telegramRefusal({ ...personal, messageType: "poll" })).toMatch(
      /only be sent from the Telegram bot/,
    );
    // The bot can do both.
    expect(telegramRefusal({ ...base, messageType: "poll" })).toBeNull();
  });
});

describe("what the content has to carry", () => {
  test("a text message needs text and nothing attached", () => {
    expect(
      contentRefusal({ platform: "whatsapp", messageType: "text" }),
    ).toMatch(/Text is required/);
    expect(
      contentRefusal({
        platform: "whatsapp",
        messageType: "text",
        text: "hi",
        mediaPaths: ["/uploads/a.jpg"],
      }),
    ).toMatch(/Remove media files/);
  });

  test("a media message needs a file", () => {
    expect(
      contentRefusal({ platform: "whatsapp", messageType: "image" }),
    ).toMatch(/Media file is required/);
  });

  test("an album needs two", () => {
    expect(
      contentRefusal({
        platform: "whatsapp",
        messageType: "album",
        mediaPaths: ["/a.jpg"],
      }),
    ).toMatch(/two images/);
  });

  test("an interactive message carries its own payload", () => {
    expect(
      contentRefusal({ platform: "whatsapp", messageType: "poll" }),
    ).toBeNull();
  });

  test("WhatsApp's own refusals are applied before anything is queued", () => {
    // Otherwise WhatsApp refuses it minutes later, in the queue, as an opaque
    // failure with the operator long gone.
    expect(
      contentRefusal({
        platform: "whatsapp",
        messageType: "document",
        mediaPaths: ["/a.pdf"],
        jid: "12345@newsletter",
      }),
    ).toMatch(/does not accept a document/);
    expect(
      contentRefusal({
        platform: "whatsapp",
        messageType: "album",
        mediaPaths: ["/a.jpg", "/b.jpg"],
        jid: "status@broadcast",
      }),
    ).toMatch(/does not accept an? album/);
  });

  test("an album is a WhatsApp type and not a Telegram one", () => {
    expect(
      contentRefusal({
        platform: "telegram",
        messageType: "album",
        mediaPaths: ["/a.jpg", "/b.jpg"],
      }),
    ).toMatch(/Invalid message type/);
  });
});

describe("recurring campaigns", () => {
  test("are refused, because a campaign has no series to hang on", () => {
    expect(recurrenceRefusal({ recurrence: "daily", route: "label" })).toMatch(
      /Recurring campaigns/,
    );
    expect(
      recurrenceRefusal({ recurrence: "daily", route: "local_group" }),
    ).toBeTruthy();
  });

  test("a single target may recur", () => {
    expect(
      recurrenceRefusal({ recurrence: "daily", route: "single" }),
    ).toBeNull();
  });
});

describe("who owns the uploaded files", () => {
  const files = [{ path: "/uploads/a.jpg" }, { path: "/uploads/b.jpg" }];

  test("nothing claimed means everything deleted", () => {
    // The default has to be deletion: a validation failure leaves files that
    // no job will ever reference.
    const media = createMediaClaim(files);
    media.release();
    expect(cleanupFiles).toHaveBeenCalledWith([
      "/uploads/a.jpg",
      "/uploads/b.jpg",
    ]);
  });

  test("a claimed file survives", () => {
    const media = createMediaClaim(files);
    media.claim(["/uploads/a.jpg"]);
    media.release();
    expect(cleanupFiles).toHaveBeenCalledWith(["/uploads/b.jpg"]);
  });

  test("claiming everything deletes nothing", () => {
    const media = createMediaClaim(files);
    media.claim();
    media.release();
    expect(cleanupFiles).toHaveBeenCalledWith([]);
  });

  test("a gallery copy joins the send and remembers its original", () => {
    // The copy is deleted once delivered, so this id is the only surviving
    // handle on what was actually sent.
    const media = createMediaClaim([]);
    media.addGalleryCopy("/uploads/copy-1.jpg", "gallery-1");
    expect(media.paths).toEqual(["/uploads/copy-1.jpg"]);
    expect(media.galleryIdsFor(["/uploads/copy-1.jpg"])).toEqual(["gallery-1"]);
    expect(media.galleryIdsFor(["/uploads/not-from-gallery.jpg"])).toEqual([]);
  });

  test("a request with no files releases without complaint", () => {
    const media = createMediaClaim(undefined);
    media.release();
    expect(cleanupFiles).toHaveBeenCalledWith([]);
  });
});
