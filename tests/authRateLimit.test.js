import { loginRateLimitKey } from "../src/middleware/auth.js";

function request(ip, username) {
  return { ip, body: { username }, socket: {} };
}

describe("login rate-limit keys", () => {
  test("groups IPv6 addresses from the same delegated subnet", () => {
    const first = loginRateLimitKey(request("2001:db8:abcd:1201::1", "admin"));
    const rotated = loginRateLimitKey(
      request("2001:db8:abcd:12ff::99", "admin"),
    );
    const otherSubnet = loginRateLimitKey(
      request("2001:db8:abcd:1301::1", "admin"),
    );

    expect(first).toBe(rotated);
    expect(first).not.toBe(otherSubnet);
  });

  test("keeps IPv4 clients and normalized usernames isolated", () => {
    expect(loginRateLimitKey(request("203.0.113.7", " Admin "))).toBe(
      loginRateLimitKey(request("203.0.113.7", "admin")),
    );
    expect(loginRateLimitKey(request("203.0.113.7", "admin"))).not.toBe(
      loginRateLimitKey(request("203.0.113.8", "admin")),
    );
    expect(loginRateLimitKey(request("203.0.113.7", "admin"))).not.toBe(
      loginRateLimitKey(request("203.0.113.7", "operator")),
    );
  });

  test("uses the socket address and a bounded fallback for malformed bodies", () => {
    const key = loginRateLimitKey({
      body: { username: { unexpected: true } },
      socket: { remoteAddress: "2001:db8:abcd:1201::1" },
    });

    expect(JSON.parse(key)).toEqual(["2001:db8:abcd:1200::/56", "unknown"]);
  });
});
