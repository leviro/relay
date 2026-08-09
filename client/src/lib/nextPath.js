/**
 * Where to go after signing in.
 *
 * The login page reads a destination out of its own query string, which means
 * an attacker can put anything there — `//evil.example` is a protocol-relative
 * URL that browsers happily treat as another origin, so a naive
 * `navigate(next)` is an open redirect with a login form in front of it.
 *
 * Only a same-origin path is ever returned, and never the login page itself
 * (which would loop).
 *
 * @param {unknown} raw the `next` parameter as it arrived
 * @param {string} [fallback]
 * @returns {string}
 */
export function safeNextPath(raw, fallback = "/") {
  if (typeof raw !== "string" || raw.length === 0) return fallback;
  // `//host` and `/\host` both leave the origin; a scheme (`javascript:`,
  // `https:`) is not a path at all.
  if (!raw.startsWith("/")) return fallback;
  if (raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  // A control character (a newline especially) has no business in a path
  // and is how URL-splitting tricks start.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
  if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback;
  if (raw === "/auth/login" || raw.startsWith("/auth/login?")) return fallback;
  return raw;
}

export default { safeNextPath };
