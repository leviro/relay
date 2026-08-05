import {
  ipMatchesRule,
  isIpAllowed,
  normalizeIpRule,
  parseIp,
} from "../src/lib/ipAllowlist.js";

describe("IP allowlisting", () => {
  test("matches an exact IPv4 address", () => {
    expect(ipMatchesRule("203.0.113.7", "203.0.113.7")).toBe(true);
    expect(ipMatchesRule("203.0.113.8", "203.0.113.7")).toBe(false);
  });

  test("matches an IPv4 CIDR range on a byte boundary", () => {
    expect(ipMatchesRule("10.1.2.3", "10.0.0.0/8")).toBe(true);
    expect(ipMatchesRule("11.1.2.3", "10.0.0.0/8")).toBe(false);
    expect(ipMatchesRule("192.168.4.9", "192.168.0.0/16")).toBe(true);
  });

  test("matches a CIDR range that splits a byte", () => {
    // /28 is four bits into the last octet: .16–.31 only.
    expect(ipMatchesRule("203.0.113.17", "203.0.113.16/28")).toBe(true);
    expect(ipMatchesRule("203.0.113.31", "203.0.113.16/28")).toBe(true);
    expect(ipMatchesRule("203.0.113.32", "203.0.113.16/28")).toBe(false);
    expect(ipMatchesRule("203.0.113.15", "203.0.113.16/28")).toBe(false);
  });

  test("/0 matches everything and /32 matches one host", () => {
    expect(ipMatchesRule("8.8.8.8", "0.0.0.0/0")).toBe(true);
    expect(ipMatchesRule("8.8.8.8", "8.8.8.8/32")).toBe(true);
    expect(ipMatchesRule("8.8.8.9", "8.8.8.8/32")).toBe(false);
  });

  test("treats an IPv4-mapped IPv6 address as its IPv4 host", () => {
    // Node hands over ::ffff:1.2.3.4 for an IPv4 client on a dual-stack
    // listener. Without unwrapping, every IPv4 rule silently fails to match in
    // production while working locally.
    expect(parseIp("::ffff:203.0.113.7")).toEqual(parseIp("203.0.113.7"));
    expect(ipMatchesRule("::ffff:203.0.113.7", "203.0.113.0/24")).toBe(true);
  });

  test("matches IPv6 literals and ranges", () => {
    expect(ipMatchesRule("2001:db8::1", "2001:db8::1")).toBe(true);
    expect(ipMatchesRule("2001:db8::dead:beef", "2001:db8::/32")).toBe(true);
    expect(ipMatchesRule("2001:db9::1", "2001:db8::/32")).toBe(false);
    expect(ipMatchesRule("::1", "::1")).toBe(true);
  });

  test("ignores an IPv6 zone index", () => {
    // Node reports a link-local client as `fe80::1%eth0`. The zone names the
    // interface, not the host, so it must not stop the address from parsing —
    // an unparseable address fails closed against every rule.
    expect(parseIp("fe80::1%eth0")).toEqual(parseIp("fe80::1"));
    expect(ipMatchesRule("fe80::1%eth0", "fe80::/10")).toBe(true);
    expect(isIpAllowed("fe80::1%eth0", ["fe80::1"])).toBe(true);
  });

  test("never matches across address families", () => {
    expect(ipMatchesRule("203.0.113.7", "2001:db8::/32")).toBe(false);
    expect(ipMatchesRule("2001:db8::1", "0.0.0.0/0")).toBe(false);
  });

  test("an empty list means no restriction", () => {
    // Existing keys carry no rules and must keep working.
    expect(isIpAllowed("203.0.113.7", [])).toBe(true);
    expect(isIpAllowed("203.0.113.7", undefined)).toBe(true);
  });

  test("a request from outside every rule is rejected", () => {
    const rules = ["203.0.113.0/24", "198.51.100.5"];
    expect(isIpAllowed("203.0.113.99", rules)).toBe(true);
    expect(isIpAllowed("198.51.100.5", rules)).toBe(true);
    expect(isIpAllowed("192.0.2.1", rules)).toBe(false);
  });

  test("an unparseable client address fails closed when rules are set", () => {
    // This only happens when `trust proxy` is misconfigured; allowing it would
    // defeat the allowlist entirely.
    expect(isIpAllowed(undefined, ["203.0.113.0/24"])).toBe(false);
    expect(isIpAllowed("not-an-ip", ["203.0.113.0/24"])).toBe(false);
    // With no rules there is nothing to enforce, so it stays open.
    expect(isIpAllowed(undefined, [])).toBe(true);
  });

  test("normalizes valid rules and rejects malformed ones", () => {
    expect(normalizeIpRule("  203.0.113.7 ")).toBe("203.0.113.7");
    expect(normalizeIpRule("10.0.0.0/8")).toBe("10.0.0.0/8");
    expect(normalizeIpRule("2001:db8::/32")).toBe("2001:db8::/32");

    // A typo must be rejected at the form: stored as-is it would match nothing
    // and lock the key out of every request.
    expect(() => normalizeIpRule("203.0.113.999")).toThrow(/not a valid/i);
    expect(() => normalizeIpRule("203.0.113.0/33")).toThrow(/prefix/i);
    expect(() => normalizeIpRule("2001:db8::/129")).toThrow(/prefix/i);
    expect(() => normalizeIpRule("")).toThrow(/empty/i);
  });
});
