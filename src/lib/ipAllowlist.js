/**
 * IP allowlisting for API keys.
 *
 * This replaces an "allowed origins" check that was not a security control.
 * It compared the request's `Origin` header — falling back to `req.ip` when
 * absent — against a stored list, but `Origin` is just a header: anyone
 * holding a stolen key sends the expected value from curl and passes. It only
 * ever constrained browsers, which are not the threat for a server-side key.
 *
 * An IP is different in kind: it is asserted by the network, not by the
 * caller. The one thing that can forge it is a proxy in front of the app
 * setting `X-Forwarded-For`, which is why this must be fed `req.ip` with
 * Express's `trust proxy` configured correctly — see `TRUST_PROXY` in
 * `lib/config.js`. With `trust proxy` wrong, every request appears to come
 * from the load balancer and an allowlist either blocks everything or
 * (if the balancer's own IP is listed) allows everything.
 *
 * Both IPv4 and IPv6 are supported, as literals or CIDR ranges. Node reports
 * IPv4 clients as IPv4-mapped IPv6 (`::ffff:1.2.3.4`) on a dual-stack socket,
 * so those are unwrapped before matching — without that, an IPv4 rule silently
 * never matches in production while working locally.
 */

/**
 * Parse an IPv4 literal into a 32-bit integer.
 *
 * @param {string} value
 * @returns {number|null}
 */
function parseIpv4(value) {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    result = result * 256 + octet;
  }
  return result;
}

/**
 * Parse an IPv6 literal into its sixteen bytes.
 *
 * @param {string} value
 * @returns {number[]|null}
 */
function parseIpv6(value) {
  const [head, tail, ...extra] = value.split("::");
  if (extra.length > 0) return null;

  const toGroups = (segment) =>
    segment ? segment.split(":").filter((part) => part !== "") : [];

  const headGroups = toGroups(head);
  const tailGroups = tail === undefined ? [] : toGroups(tail);

  // A trailing IPv4 form (`::ffff:1.2.3.4`) contributes two groups.
  const expand = (groups) => {
    const out = [];
    for (const group of groups) {
      if (group.includes(".")) {
        const v4 = parseIpv4(group);
        if (v4 === null) return null;
        out.push(((v4 >>> 16) & 0xffff).toString(16));
        out.push((v4 & 0xffff).toString(16));
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
        out.push(group);
      }
    }
    return out;
  };

  const headExpanded = expand(headGroups);
  const tailExpanded = expand(tailGroups);
  if (!headExpanded || !tailExpanded) return null;

  const missing = 8 - headExpanded.length - tailExpanded.length;
  if (tail === undefined) {
    if (headExpanded.length !== 8) return null;
  } else if (missing < 0) {
    return null;
  }

  const groups = [
    ...headExpanded,
    ...Array.from({ length: tail === undefined ? 0 : missing }, () => "0"),
    ...tailExpanded,
  ];
  if (groups.length !== 8) return null;

  const bytes = [];
  for (const group of groups) {
    const word = Number.parseInt(group, 16);
    bytes.push((word >> 8) & 0xff, word & 0xff);
  }
  return bytes;
}

/**
 * Normalise an address to a comparable byte array.
 *
 * IPv4 and IPv4-mapped IPv6 both collapse to four bytes, so `1.2.3.4` and
 * `::ffff:1.2.3.4` are the same host — which is what Node hands over for an
 * IPv4 client on a dual-stack listener.
 *
 * @param {string} value
 * @returns {{bytes: number[], version: 4|6}|null}
 */
export function parseIp(value) {
  const address = String(value ?? "").trim();
  if (!address) return null;

  const v4 = parseIpv4(address);
  if (v4 !== null) {
    return {
      version: 4,
      bytes: [
        (v4 >>> 24) & 0xff,
        (v4 >>> 16) & 0xff,
        (v4 >>> 8) & 0xff,
        v4 & 0xff,
      ],
    };
  }

  if (!address.includes(":")) return null;

  // A link-local address carries a zone index (`fe80::1%eth0`) identifying the
  // interface it arrived on, and Node passes it straight through into `req.ip`.
  // The zone is not part of the address, so strip it — otherwise such a client
  // parses as null and fails closed against every rule.
  const zoned = address.indexOf("%");
  const bytes = parseIpv6(zoned === -1 ? address : address.slice(0, zoned));
  if (!bytes) return null;

  // ::ffff:a.b.c.d — an IPv4 host wearing an IPv6 hat.
  const isMapped =
    bytes.slice(0, 10).every((byte) => byte === 0) &&
    bytes[10] === 0xff &&
    bytes[11] === 0xff;
  if (isMapped) return { version: 4, bytes: bytes.slice(12) };

  return { version: 6, bytes };
}

/**
 * Validate a rule for storage: a literal address or a CIDR range.
 *
 * @param {string} rule
 * @returns {string} the normalized rule
 * @throws when the rule cannot be parsed, so a typo is rejected at the form
 *   rather than silently locking the key out of every request
 */
export function normalizeIpRule(rule) {
  const trimmed = String(rule ?? "").trim();
  if (!trimmed) throw new Error("An IP rule cannot be empty");

  const [address, prefix] = trimmed.split("/");
  const parsed = parseIp(address);
  if (!parsed) throw new Error(`"${trimmed}" is not a valid IP address`);

  if (prefix === undefined)
    return parsed.version === 4 ? address.trim() : trimmed;

  const bits = Number(prefix);
  const max = parsed.version === 4 ? 32 : 128;
  if (!Number.isInteger(bits) || bits < 0 || bits > max) {
    throw new Error(`"${trimmed}" has an invalid prefix length`);
  }
  return `${address.trim()}/${bits}`;
}

/**
 * Normalise a whole allowlist, accepting either an array or the
 * comma/newline-separated string the form posts.
 *
 * @param {unknown} rules
 * @returns {string[]}
 */
export function normalizeIpRules(rules) {
  if (rules === undefined || rules === null || rules === "") return [];
  const list = Array.isArray(rules) ? rules : String(rules).split(/[\n,]/);
  const normalized = list
    .map((rule) => String(rule).trim())
    .filter(Boolean)
    .map(normalizeIpRule);
  return [...new Set(normalized)];
}

/**
 * Does `ip` fall inside `rule`?
 *
 * @param {string} ip
 * @param {string} rule literal address or CIDR
 * @returns {boolean}
 */
export function ipMatchesRule(ip, rule) {
  const [ruleAddress, rulePrefix] = String(rule ?? "")
    .trim()
    .split("/");
  const target = parseIp(ip);
  const network = parseIp(ruleAddress);
  if (!target || !network) return false;
  if (target.version !== network.version) return false;

  const maxBits = target.bytes.length * 8;
  const bits = rulePrefix === undefined ? maxBits : Number(rulePrefix);
  if (!Number.isInteger(bits) || bits < 0 || bits > maxBits) return false;

  const wholeBytes = Math.floor(bits / 8);
  for (let i = 0; i < wholeBytes; i++) {
    if (target.bytes[i] !== network.bytes[i]) return false;
  }

  const remaining = bits % 8;
  if (remaining === 0) return true;
  const mask = (0xff << (8 - remaining)) & 0xff;
  return (
    (target.bytes[wholeBytes] & mask) === (network.bytes[wholeBytes] & mask)
  );
}

/**
 * Is this address allowed by any rule?
 *
 * An empty list means "no restriction" — the same convention the key model has
 * always used, so an existing key keeps working.
 *
 * @param {string} ip
 * @param {string[]} rules
 * @returns {boolean}
 */
export function isIpAllowed(ip, rules) {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  // An unparseable client address with rules in force fails closed. That only
  // happens when `trust proxy` is misconfigured, and silently allowing the
  // request would defeat the entire allowlist.
  if (!parseIp(ip)) return false;
  return rules.some((rule) => ipMatchesRule(ip, rule));
}
