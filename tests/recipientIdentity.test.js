import {
  chatKindKey,
  looksLikePhone,
  recipientIdentity,
  recipientLabel,
} from "../client/src/lib/recipientIdentity.js";

/**
 * Naming the recipient of a job row.
 *
 * The bug this encodes: `recipient_phone` is the JID's local part, so for a
 * newsletter it is an 18-digit id. The queue printed that under the heading
 * "Unknown" and the details dialog labelled it "Phone" — two different ways of
 * telling the operator something untrue about who the message went to.
 *
 * Printing the id instead was the next attempt and is no better: an 18-digit
 * newsletter id is not a name, and nothing on the screen tells the operator
 * what it is. A row now falls back to the *kind* of chat, and the id keeps its
 * labelled row with a copy button in the details dialog.
 */

describe("telling a phone number from a chat id", () => {
  test.each([
    ["201005095412", true],
    ["+20 100 509 5412", true],
    ["1234567", true],
    // WhatsApp group and newsletter ids are far longer than E.164 allows.
    ["120363417751622227", false],
    ["123456", false],
    ["", false],
    [null, false],
    ["@username", false],
  ])("%s", (value, expected) => {
    expect(looksLikePhone(value)).toBe(expected);
  });
});

describe("what a row shows for its recipient", () => {
  test("a saved contact shows the name and the number", () => {
    const identity = recipientIdentity({
      recipient_name: "Ahmed",
      recipient_phone: "201005095412",
      jid: "201005095412@s.whatsapp.net",
    });
    expect(identity.primary).toBe("Ahmed");
    expect(identity.secondary).toBe("201005095412");
  });

  test("a bare number shows the number once, not twice", () => {
    const identity = recipientIdentity({
      recipient_name: "",
      recipient_phone: "201005095412",
      jid: "201005095412@s.whatsapp.net",
    });
    expect(identity.primary).toBe("201005095412");
    // Already the heading — repeating it as a labelled row is noise.
    expect(identity.secondary).toBe("");
  });

  test("an unnamed newsletter never reaches the row as an id", () => {
    const job = {
      recipient_name: "",
      recipient_phone: "120363417751622227",
      jid: "120363417751622227@newsletter",
    };
    const identity = recipientIdentity(job);
    expect(identity.phone).toBe("");
    expect(identity.secondary).toBe("");
    // Nothing human-readable is known, so the caller renders the fallback.
    expect(identity.primary).toBe("");
    expect(identity.fallbackKey).toBe("chatKind.channel");
    expect(recipientLabel(job, (key) => key)).toBe("chatKind.channel");
  });

  test("a named group keeps its name and offers no fake number", () => {
    const identity = recipientIdentity({
      recipient_name: "Team",
      recipient_phone: "120363028712345678",
      jid: "120363028712345678@g.us",
    });
    expect(identity.primary).toBe("Team");
    expect(identity.secondary).toBe("");
  });

  test("camelCase DTO spellings work too", () => {
    const identity = recipientIdentity({
      recipientName: "Ahmed",
      recipientPhone: "201005095412",
      jid: "201005095412@s.whatsapp.net",
    });
    expect(identity.primary).toBe("Ahmed");
  });

  test("an empty job does not throw", () => {
    expect(recipientIdentity(null).primary).toBe("");
  });

  test("a LID-addressed person is a person, not an unknown", () => {
    // A filter that tests for `@s.whatsapp.net` drops every LID chat; this is
    // the client-side half of that rule.
    expect(chatKindKey("12345678901234@lid")).toBe("chatKind.person");
  });

  test.each([
    ["201005095412@s.whatsapp.net", "chatKind.person"],
    ["120363028712345678@g.us", "chatKind.group"],
    ["120363417751622227@newsletter", "chatKind.channel"],
    ["status@broadcast", "chatKind.status"],
    ["", "chatKind.unknown"],
    [null, "chatKind.unknown"],
  ])("chatKindKey(%s)", (jid, expected) => {
    expect(chatKindKey(jid)).toBe(expected);
  });
});
