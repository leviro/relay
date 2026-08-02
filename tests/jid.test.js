import { describe, expect, test } from "@jest/globals";
import { normalizeJid } from "../src/lib/jid.js";

describe("JID normalization", () => {
  test("normalizes plain and formatted international phone numbers", () => {
    expect(normalizeJid("201000000000")).toBe("201000000000@s.whatsapp.net");
    expect(normalizeJid("+20 100-000-0000")).toBe(
      "201000000000@s.whatsapp.net",
    );
  });

  test("preserves explicit WhatsApp JIDs", () => {
    expect(normalizeJid("12345@g.us")).toBe("12345@g.us");
    expect(normalizeJid("status@broadcast")).toBe("status@broadcast");
  });

  test("rejects empty and non-numeric bare identifiers", () => {
    expect(normalizeJid(" ")).toBeNull();
    expect(normalizeJid("not-a-phone")).toBeNull();
  });
});
