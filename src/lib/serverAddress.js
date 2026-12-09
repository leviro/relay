import net from "node:net";

/**
 * Normalise a configured bind address: surrounding whitespace is trimmed,
 * and a bracketed IPv6 address (`[::1]`) is stored bare (`::1`) — Node's
 * `server.listen` does a DNS lookup on the bracketed form and fails, while
 * the bare form binds. Blank or unset returns `undefined`, which is how
 * "not configured" is spelled for `APP_BIND_ADDRESS`.
 *
 * @param {string | undefined} value
 * @returns {string | undefined}
 */
export function normalizeBindAddress(value) {
  if (!value?.trim()) return undefined;
  const trimmed = value.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Whether a value is a usable bind address: an IP address or a hostname —
 * never a port, a URL, or a CIDR. A dotted quad that is not a valid IPv4
 * address (`256.0.0.1`, `1.2.3.4.5`) is not a hostname either: every label
 * is numeric, so it can only be an IP address, and a bad one at that.
 * Blank or unset is valid: it means "not configured".
 *
 * @param {string | undefined} value
 * @returns {boolean}
 */
export function isBindAddress(value) {
  if (!value?.trim()) return true;
  const trimmed = value.trim();
  if (trimmed.startsWith("[") || trimmed.endsWith("]")) {
    return (
      trimmed.startsWith("[") &&
      trimmed.endsWith("]") &&
      net.isIP(trimmed.slice(1, -1)) === 6
    );
  }
  if (net.isIP(trimmed) !== 0) return true;
  const labels = trimmed.split(".");
  if (labels.every((label) => /^\d+$/.test(label))) return false;
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/.test(
    trimmed,
  );
}

/**
 * Whether a value is a bare origin: an `http(s)` URL with a host (and
 * optional port) and nothing else — no path, query, fragment, or userinfo.
 * A lone trailing slash is tolerated (and stripped where the value is
 * exposed); anything after the host is refused, because an origin with a
 * path in it never matches the origin a browser actually sends. Blank or
 * unset is valid: it means "not configured".
 *
 * @param {string | undefined} value
 * @returns {boolean}
 */
export function isBareOrigin(value) {
  if (!value?.trim()) return true;
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return false;
  }
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    url.username === "" &&
    url.password === "" &&
    (url.pathname === "" || url.pathname === "/") &&
    url.search === "" &&
    url.hash === ""
  );
}

/** Build a valid HTTP origin from a normalized hostname or IP address. */
export function httpOrigin(host, port) {
  const hostname = net.isIP(host) === 6 ? `[${host}]` : host;
  return `http://${hostname}:${port}`;
}
