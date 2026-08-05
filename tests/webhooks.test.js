import crypto from "node:crypto";
import {
  isBlockedAddress,
  normalizeWebhookUrl,
} from "../src/lib/ssrfGuard.js";
import { secretHint, signPayload } from "../src/services/webhooks.js";

/**
 * A webhook URL is typed by an operator and then requested by the server, which
 * is the textbook SSRF shape. The interesting targets are not public: the cloud
 * metadata endpoint hands out instance credentials to anything that asks, and
 * loopback reaches this app's own admin surface, Redis and MongoDB from inside
 * the trust boundary.
 */

describe("blocked address ranges", () => {
  test("refuses loopback, link-local and the private blocks", () => {
    // 169.254.169.254 is the one that matters most: on every major cloud it
    // returns instance credentials with no authentication at all.
    for (const address of [
      "127.0.0.1",
      "127.9.9.9",
      "169.254.169.254",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "0.0.0.0",
      "100.64.0.1",
      "::1",
      "fe80::1",
      "fd00::1",
    ]) {
      expect(isBlockedAddress(address)).toBe(true);
    }
  });

  test("allows ordinary public addresses", () => {
    for (const address of [
      "8.8.8.8",
      "1.1.1.1",
      "203.0.113.7",
      "172.32.0.1",
      "2606:4700::1111",
    ]) {
      expect(isBlockedAddress(address)).toBe(false);
    }
  });

  test("an address that will not parse is treated as blocked", () => {
    // Not-provably-safe is not safe. Failing open here would turn any parser
    // gap into a bypass.
    expect(isBlockedAddress("not-an-address")).toBe(true);
    expect(isBlockedAddress("")).toBe(true);
  });

  test("172.16.0.0/12 stops where RFC 1918 says it does", () => {
    // The off-by-one that makes this range worth its own test: /12 covers
    // 172.16–172.31, not 172.16–172.16 and not all of 172.x.
    expect(isBlockedAddress("172.15.255.255")).toBe(false);
    expect(isBlockedAddress("172.16.0.0")).toBe(true);
    expect(isBlockedAddress("172.31.255.255")).toBe(true);
    expect(isBlockedAddress("172.32.0.0")).toBe(false);
  });
});

describe("normalizeWebhookUrl", () => {
  test("accepts ordinary http and https URLs", () => {
    expect(normalizeWebhookUrl("https://hooks.example.com/wa")).toBe(
      "https://hooks.example.com/wa",
    );
    expect(normalizeWebhookUrl("  http://example.com/x  ")).toBe(
      "http://example.com/x",
    );
  });

  test("rejects schemes fetch should never be pointed at", () => {
    for (const url of [
      "file:///etc/passwd",
      "ftp://example.com/x",
      "gopher://example.com",
    ]) {
      expect(() => normalizeWebhookUrl(url)).toThrow(/http or https/i);
    }
  });

  test("rejects credentials in the URL", () => {
    // They would be logged with the URL and sent to whatever the host resolves
    // to; a webhook authenticates with its signature instead.
    expect(() =>
      normalizeWebhookUrl("https://user:pass@example.com/hook"),
    ).toThrow(/credentials/i);
  });

  test("rejects a literal private address at write time", () => {
    for (const url of [
      "http://127.0.0.1:3000/hook",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]:3000/hook",
      "http://192.168.0.5/hook",
    ]) {
      expect(() => normalizeWebhookUrl(url)).toThrow(/private address/i);
    }
  });

  test("rejects an empty or unparseable value", () => {
    expect(() => normalizeWebhookUrl("")).toThrow(/required/i);
    expect(() => normalizeWebhookUrl("not a url")).toThrow(/not a valid URL/i);
  });
});

describe("signing", () => {
  const SECRET = "s3cret";
  const BODY = JSON.stringify({ event: "message.sent", data: { id: "x" } });

  test("signs the timestamp and the body together", () => {
    // The timestamp has to be *inside* the MAC. A signature over the body alone
    // stays valid for as long as the secret does, so a captured delivery could
    // be replayed forever.
    const expected = crypto
      .createHmac("sha256", SECRET)
      .update(`1700000000.${BODY}`)
      .digest("hex");

    expect(signPayload("1700000000", BODY, SECRET)).toBe(`sha256=${expected}`);
  });

  test("a different timestamp produces a different signature", () => {
    expect(signPayload("1700000000", BODY, SECRET)).not.toBe(
      signPayload("1700000001", BODY, SECRET),
    );
  });

  test("a different secret produces a different signature", () => {
    expect(signPayload("1700000000", BODY, SECRET)).not.toBe(
      signPayload("1700000000", BODY, "other"),
    );
  });
});

describe("secretHint", () => {
  test("previews four characters from each end", () => {
    expect(secretHint("abcdefghijklmnop")).toBe("abcd…mnop");
  });

  test("masks a short value entirely rather than revealing most of it", () => {
    expect(secretHint("abcd")).toBe("****");
    expect(secretHint("")).toBe("");
  });
});
