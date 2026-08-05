import {
  isMatchedShape,
  linkShape,
  telegramChatKind,
  waChatKind,
} from "../src/lib/chatKind.js";

/**
 * The links page groups mirroring rules by shape — group to group, channel to
 * channel — and that only works if both platforms are classified into one
 * vocabulary. A wrong classification does not break a send; it quietly hides a
 * rule from the filter the operator used to look for it.
 */

describe("WhatsApp JIDs", () => {
  test("reads the kind from the suffix", () => {
    expect(waChatKind("201001234567@s.whatsapp.net")).toBe("person");
    expect(waChatKind("120363000000000000@g.us")).toBe("group");
    expect(waChatKind("120363000000000000@newsletter")).toBe("channel");
    expect(waChatKind("status@broadcast")).toBe("status");
  });

  test("treats @lid as a person", () => {
    // WhatsApp hands out this privacy-preserving identifier for an individual
    // in some contexts; classifying it as unknown would drop those rules out
    // of the "people" filter.
    expect(waChatKind("12345@lid")).toBe("person");
  });

  test("status is not a person, despite ending in @broadcast", () => {
    expect(waChatKind("status@broadcast")).not.toBe("person");
  });

  test("an unrecognized or missing JID is unknown, never a guess", () => {
    expect(waChatKind("something@unknown.domain")).toBe("unknown");
    expect(waChatKind("")).toBe("unknown");
    expect(waChatKind(null)).toBe("unknown");
  });
});

describe("Telegram chat types", () => {
  test("a supergroup is a group", () => {
    // A supergroup is only a group that outgrew the original member limit.
    // Splitting them would make "group ↔ group" miss half the rules.
    expect(telegramChatKind("group")).toBe("group");
    expect(telegramChatKind("supergroup")).toBe("group");
  });

  test("private is a person and channel is a channel", () => {
    expect(telegramChatKind("private")).toBe("person");
    expect(telegramChatKind("channel")).toBe("channel");
  });

  test("a link to a chat the directory has never seen is unknown", () => {
    expect(telegramChatKind(undefined)).toBe("unknown");
    expect(telegramChatKind("bot")).toBe("unknown");
  });
});

describe("link shape", () => {
  test("is ordered WhatsApp-first, so the reverse pair is a different shape", () => {
    // A WhatsApp group feeding a Telegram channel is genuinely not the same
    // rule as a WhatsApp channel feeding a Telegram group.
    expect(linkShape("group", "channel")).toBe("group-channel");
    expect(linkShape("channel", "group")).toBe("channel-group");
  });

  test("matched means both sides are the same known kind", () => {
    expect(isMatchedShape("group", "group")).toBe(true);
    expect(isMatchedShape("channel", "channel")).toBe(true);
    expect(isMatchedShape("group", "channel")).toBe(false);
  });

  test("two unknowns are not a match", () => {
    // Otherwise every unclassified pair would appear under "like for like",
    // which is exactly the filter an operator uses to confirm a rule is sane.
    expect(isMatchedShape("unknown", "unknown")).toBe(false);
  });
});
