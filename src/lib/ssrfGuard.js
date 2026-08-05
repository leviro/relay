/**
 * Destination checks for outbound requests to an operator-supplied URL.
 *
 * A webhook URL is typed by a human into a form, which makes it a request the
 * server will make on that human's behalf to wherever they said — the textbook
 * SSRF shape. The interesting targets are not on the public internet: the cloud
 * metadata endpoint (`169.254.169.254`) hands out instance credentials to
 * anything that asks, and `127.0.0.1` reaches this app's own admin surface,
 * Redis and MongoDB from inside the trust boundary.
 *
 * Three checks, and all three are needed:
 *
 * 1. **Scheme.** Only http and https. `file:`, `gopher:` and friends reach
 *    things `fetch` should never be pointed at.
 * 2. **Address.** The hostname is resolved and every answer is checked against
 *    the private ranges below. Resolution matters because a public hostname can
 *    be pointed at `127.0.0.1` by whoever controls its DNS.
 * 3. **Redirects.** Enforced at the call site with `redirect: "manual"` — a URL
 *    that passes every check here can still answer `302 http://169.254.169.254`,
 *    and `fetch` would follow it without asking again.
 *
 * DNS rebinding — an answer that passes the check and a different one at
 * connect time — is not defeated by this and cannot be from inside `fetch`,
 * which offers no hook between resolution and connection. Closing it needs an
 * egress proxy or a custom agent that pins the checked address. The comment is
 * here so that gap is a known limit rather than an assumed guarantee.
 */

import dns from "node:dns/promises";
import { ipMatchesRule, parseIp } from "./ipAllowlist.js";

/**
 * Ranges no outbound request from this app has any business reaching.
 * Loopback, link-local (which covers cloud metadata), the RFC 1918 private
 * blocks, carrier-grade NAT, and the IPv6 equivalents.
 */
const BLOCKED_RANGES = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "224.0.0.0/4",
  "240.0.0.0/4",
  "::/128",
  "::1/128",
  "fc00::/7",
  "fe80::/10",
  "ff00::/8",
];

/** Response bodies larger than this are not read — a webhook reply is an ack. */
export const MAX_RESPONSE_BYTES = 64 * 1024;

/**
 * @param {string} address
 * @returns {boolean} true when the address is inside a range we refuse to reach
 */
export function isBlockedAddress(address) {
  // An address that will not parse cannot be shown to be safe, so it is not
  // treated as safe.
  if (!parseIp(address)) return true;
  return BLOCKED_RANGES.some((range) => ipMatchesRule(address, range));
}

/**
 * Validate a URL for storage. Structural checks only — no DNS — so a form can
 * reject an obviously wrong value without waiting on a resolver.
 *
 * @param {string} value
 * @returns {string} the normalized URL
 * @throws when the URL cannot be used as a webhook destination
 */
export function normalizeWebhookUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) throw new Error("A webhook URL is required");

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`"${raw}" is not a valid URL`);
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("A webhook URL must use http or https");
  }
  if (url.username || url.password) {
    // Credentials in the URL would be logged with it and sent to whatever the
    // host resolves to; a webhook authenticates with its signature instead.
    throw new Error("A webhook URL cannot carry credentials");
  }
  // A bare literal can be rejected now rather than at send time. A hostname
  // still has to be resolved, which is `assertPublicDestination`'s job.
  if (
    isLiteralAddress(url.hostname) &&
    isBlockedAddress(stripBrackets(url.hostname))
  ) {
    throw new Error("A webhook URL cannot point at a private address");
  }

  return url.toString();
}

function stripBrackets(hostname) {
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
}

function isLiteralAddress(hostname) {
  return Boolean(parseIp(stripBrackets(hostname)));
}

/**
 * Resolve the destination and refuse it if any answer is private.
 *
 * *Every* answer is checked, not just the first: a host that returns one public
 * address and one loopback address would otherwise be reachable on a retry.
 *
 * @param {string} target a URL string
 * @throws when the destination resolves anywhere it should not
 */
export async function assertPublicDestination(target) {
  const url = new URL(target);
  const hostname = stripBrackets(url.hostname);

  if (isLiteralAddress(hostname)) {
    if (isBlockedAddress(hostname)) {
      throw new Error(`Refusing to call a private address (${hostname})`);
    }
    return;
  }

  let answers;
  try {
    answers = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error(`Could not resolve ${hostname}`);
  }
  if (answers.length === 0) throw new Error(`Could not resolve ${hostname}`);

  const blocked = answers.find((answer) => isBlockedAddress(answer.address));
  if (blocked) {
    throw new Error(
      `${hostname} resolves to a private address (${blocked.address})`,
    );
  }
}
