import { encryptSecret } from "../src/lib/secretCrypto.js";
import {
  decryptBotToken,
  encryptBotToken,
  looksEncryptedBotToken,
} from "../src/lib/telegramBotTokenCrypto.js";

// A synthetic token: the real shape, a value that was never issued.
const TOKEN = "123456789:AAHsyntheticTestTokenValue-NotARealToken";

describe("Telegram bot token encryption", () => {
  test("round-trips a token", () => {
    const stored = encryptBotToken(TOKEN);
    expect(stored).not.toContain(TOKEN);
    expect(stored).not.toContain("AAHsynthetic");
    expect(decryptBotToken(stored)).toBe(TOKEN);
  });

  test("a ciphertext is different every time", () => {
    // A deterministic ciphertext would leak that two installs share a token.
    expect(encryptBotToken(TOKEN)).not.toBe(encryptBotToken(TOKEN));
  });

  test("looksEncrypted distinguishes ciphertext from a plaintext token", () => {
    expect(looksEncryptedBotToken(TOKEN)).toBe(false);
    expect(looksEncryptedBotToken(encryptBotToken(TOKEN))).toBe(true);
    expect(looksEncryptedBotToken(null)).toBe(false);
    expect(looksEncryptedBotToken("")).toBe(false);
  });

  test("a legacy plaintext token still decrypts, so old rows keep working", () => {
    expect(decryptBotToken(TOKEN)).toBe(TOKEN);
    expect(decryptBotToken(null)).toBe(null);
    expect(decryptBotToken("")).toBe("");
  });

  test("decrypting under another purpose fails rather than returning garbage", () => {
    const stored = encryptSecret(TOKEN, "telegram-user-session");
    expect(() => decryptBotToken(stored)).toThrow();
  });

  test("a tampered ciphertext fails rather than returning garbage", () => {
    const stored = encryptBotToken(TOKEN);
    const tampered = `${stored.slice(0, -2)}00`;
    expect(() => decryptBotToken(tampered)).toThrow();
  });
});
