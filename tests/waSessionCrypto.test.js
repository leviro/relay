/**
 * Encryption of the stored WhatsApp session.
 *
 * The property that matters most here is the failure mode: a value that will
 * not decrypt has to raise a typed error, because the alternative — returning
 * nothing — is indistinguishable from an unpaired install and sends the
 * operator to a QR code they do not need.
 */

import { describe, expect, jest, test } from "@jest/globals";
import {
  decryptSessionValue,
  encryptSessionValue,
  looksEncrypted,
  WaSessionDecryptionError,
} from "../src/lib/waSessionCrypto.js";

const CREDS = JSON.stringify({
  me: { id: "201558250954:12@s.whatsapp.net", name: "Abdo Diab" },
  noiseKey: { private: { type: "Buffer", data: "AAECAw==" } },
});

describe("encryptSessionValue", () => {
  test("round-trips the credential JSON", () => {
    const stored = encryptSessionValue(CREDS);
    expect(stored).not.toContain("noiseKey");
    expect(decryptSessionValue(stored, "creds")).toBe(CREDS);
  });

  test("uses a fresh IV, so identical credentials do not store identically", () => {
    expect(encryptSessionValue(CREDS)).not.toBe(encryptSessionValue(CREDS));
  });
});

describe("looksEncrypted", () => {
  test("recognizes its own output", () => {
    expect(looksEncrypted(encryptSessionValue(CREDS))).toBe(true);
  });

  test("rejects the plaintext JSON of a pre-encryption row", () => {
    expect(looksEncrypted(CREDS)).toBe(false);
    expect(looksEncrypted('"a string value"')).toBe(false);
    expect(looksEncrypted("[1,2,3]")).toBe(false);
    expect(looksEncrypted("")).toBe(false);
  });
});

describe("decryptSessionValue", () => {
  test("passes a legacy plaintext row through untouched", () => {
    expect(decryptSessionValue(CREDS, "creds")).toBe(CREDS);
  });

  test("throws a typed error when the key does not match", async () => {
    // Re-import the module under a different key, so the ciphertext below was
    // produced by a configuration this instance no longer has.
    const stored = encryptSessionValue(CREDS);

    jest.resetModules();
    const previous = process.env.WA_SESSION_ENCRYPTION_KEY;
    process.env.WA_SESSION_ENCRYPTION_KEY =
      "a-completely-different-32-character-key!";
    try {
      const rotated = await import("../src/lib/waSessionCrypto.js");
      expect(() => rotated.decryptSessionValue(stored, "creds")).toThrow(
        rotated.WaSessionDecryptionError,
      );
      try {
        rotated.decryptSessionValue(stored, "creds");
      } catch (error) {
        expect(error.code).toBe("wa_session_decrypt_failed");
        expect(error.recordKey).toBe("creds");
        expect(error.message).toContain("WA_SESSION_ENCRYPTION_KEY");
      }
    } finally {
      if (previous === undefined) delete process.env.WA_SESSION_ENCRYPTION_KEY;
      else process.env.WA_SESSION_ENCRYPTION_KEY = previous;
      jest.resetModules();
    }
  });

  test("throws on a tampered ciphertext rather than returning garbage", () => {
    const stored = encryptSessionValue(CREDS);
    const [iv, tag, body] = stored.split(":");
    const flipped = `${iv}:${tag}:${body.slice(0, -2)}${body.endsWith("00") ? "11" : "00"}`;

    expect(() => decryptSessionValue(flipped, "app-state-sync-key-0")).toThrow(
      WaSessionDecryptionError,
    );
  });
});
