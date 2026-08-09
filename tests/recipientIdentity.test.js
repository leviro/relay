import {
  looksLikePhone,
  recipientIdentity,
} from "../client/src/lib/recipientIdentity.js";

/**
 * Naming the recipient of a job row.
 *
 * The bug this encodes: `recipient_phone` is the JID's local part, so for a
 * newsletter it is an 18-digit id. The queue printed that under the heading
 * "Unknown" and the details dialog labelled it "Phone" — two different ways of
 * telling the operator something untrue about who the message went to.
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

  test("a newsletter shows its id, and never calls it a phone", () => {
    const identity = recipientIdentity({
      recipient_name: "",
      recipient_phone: "120363417751622227",
      jid: "120363417751622227@newsletter",
    });
    expect(identity.phone).toBe("");
    expect(identity.secondary).toBe("");
    // The id, not "Unknown": the row already knew the answer.
    expect(identity.primary).toBe("120363417751622227@newsletter");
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
});
