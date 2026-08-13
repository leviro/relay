import {
  ALL_MESSAGE_TYPES,
  allowedTypesFor,
  contentGap,
  typeRefusal,
} from "../src/lib/editableTypes.js";

/**
 * Which types a queued message may be changed into.
 *
 * This is the half of "edit a scheduled message" that has to be right, because
 * the failure it prevents is silent on one side and confusing on the other: a
 * document retyped onto a channel is a send WhatsApp refuses, and a poll
 * retyped onto the Telegram personal account is a call MTProto does not have.
 * Both would surface as a job that fails hours later, at the scheduled time,
 * with the operator nowhere near the screen.
 *
 * Pure, so the endpoint and the DTO can share one answer — the dialog offers
 * exactly what the server would accept, which is the same arrangement the edit
 * and recall windows already have.
 */

describe("what a WhatsApp destination accepts", () => {
  test("a person takes everything", () => {
    const allowed = allowedTypesFor(
      { jid: "20100@s.whatsapp.net" },
      "whatsapp",
    );
    expect(allowed).toEqual(ALL_MESSAGE_TYPES);
  });

  test("a LID-addressed person is still a person", () => {
    // A filter that tests for `@s.whatsapp.net` drops every LID-addressed
    // chat, and WhatsApp now hands those out as often as numbers.
    expect(allowedTypesFor({ jid: "8877@lid" }, "whatsapp")).toEqual(
      ALL_MESSAGE_TYPES,
    );
  });

  test("a channel takes no documents", () => {
    const allowed = allowedTypesFor({ jid: "1234@newsletter" }, "whatsapp");
    expect(allowed).not.toContain("document");
    expect(allowed).toContain("image");
    expect(allowed).toContain("album");
    expect(
      typeRefusal("document", {
        platform: "whatsapp",
        jid: "1234@newsletter",
      }),
    ).toBe("channel");
  });

  test("a status update takes neither documents nor albums", () => {
    const allowed = allowedTypesFor({ jid: "status@broadcast" }, "whatsapp");
    expect(allowed).not.toContain("document");
    expect(allowed).not.toContain("album");
    expect(allowed).toContain("image");
    expect(
      typeRefusal("album", {
        platform: "whatsapp",
        jid: "status@broadcast",
      }),
    ).toBe("status");
  });

  test("a group takes everything, including documents", () => {
    expect(allowedTypesFor({ jid: "9988@g.us" }, "whatsapp")).toContain(
      "document",
    );
  });
});

describe("what a Telegram destination accepts", () => {
  test("the bot takes everything except albums", () => {
    const allowed = allowedTypesFor({ identity: "bot" }, "telegram");
    expect(allowed).not.toContain("album");
    expect(allowed).toContain("poll");
    expect(allowed).toContain("audio");
    expect(allowed).toContain("document");
  });

  test("the personal account has no voice notes and no keyboards", () => {
    // MTProto is not the Bot API with a different token: it has no voice-note
    // message and no `reply_markup`, so these do not exist on that path.
    const allowed = allowedTypesFor({ identity: "personal" }, "telegram");
    expect(allowed).not.toContain("audio");
    expect(allowed).not.toContain("poll");
    expect(allowed).not.toContain("buttons");
    expect(allowed).not.toContain("list");
    expect(allowed).toContain("image");
    expect(allowed).toContain("video");
    expect(allowed).toContain("document");
  });

  test("names which rule refused, so the client can say which", () => {
    expect(typeRefusal("album", { platform: "telegram" })).toBe("telegram");
    expect(
      typeRefusal("poll", { platform: "telegram", identity: "personal" }),
    ).toBe("telegramPersonal");
  });

  test("an identity that was not recorded is treated as the bot", () => {
    // The field defaults to "bot" on the model, and an older row may not
    // carry it at all. Assuming "personal" would hide four types for no
    // reason; assuming "bot" matches what the send path will actually do.
    expect(allowedTypesFor({}, "telegram")).toContain("poll");
  });
});

describe("a type nobody defined", () => {
  test("is refused rather than quietly allowed", () => {
    expect(
      typeRefusal("sticker", { platform: "whatsapp", jid: "1@g.us" }),
    ).toBe("unknown");
    expect(typeRefusal("", { platform: "telegram" })).toBe("unknown");
  });
});

describe("whether the content matches the type", () => {
  test("a text message needs words, not whitespace", () => {
    expect(contentGap("text", { text: "hello" })).toBeNull();
    expect(contentGap("text", { text: "   " })).toBe("text");
    expect(contentGap("text", {})).toBe("text");
  });

  test("a media message needs a file", () => {
    expect(contentGap("image", { mediaPaths: ["/a.png"] })).toBeNull();
    expect(contentGap("video", { mediaPaths: [] })).toBe("media");
    // A caption is not a substitute for the picture.
    expect(contentGap("image", { text: "caption only" })).toBe("media");
  });

  test("an album needs more than one", () => {
    // One picture is a photo, and WhatsApp renders a single-child album as a
    // bare image anyway — so accepting it would silently change the type.
    expect(contentGap("album", { mediaPaths: ["/a.png"] })).toBe("album");
    expect(
      contentGap("album", { mediaPaths: ["/a.png", "/b.png"] }),
    ).toBeNull();
  });

  test("an interactive message needs its payload, not a caption", () => {
    expect(contentGap("poll", { text: "question?" })).toBe("interactive");
    expect(
      contentGap("poll", { interactive: { question: "q", options: ["a"] } }),
    ).toBeNull();
  });
});
