/**
 * Proxy URL handling: normalize, validate, mask.
 *
 * Pure and dependency-free on purpose — the API process validates what the
 * operator saves and the worker validates what it is about to use, and
 * neither check should drag an agent library or a model in with it.
 *
 * A proxy URL routinely carries credentials (`socks5://user:pass@host:1080`),
 * which drives two rules elsewhere: it is stored as AES-256-GCM ciphertext,
 * and it only ever reaches a response or a log line through `maskProxyUrl`.
 */

/**
 * The schemes the two agent libraries actually implement:
 * `https-proxy-agent` for http/https CONNECT proxies, `socks-proxy-agent`
 * for the SOCKS family.
 */
export const PROXY_SCHEMES = [
  "http:",
  "https:",
  "socks:",
  "socks4:",
  "socks4a:",
  "socks5:",
  "socks5h:",
];

/**
 * @param {unknown} raw operator input
 * @returns {string|null} trimmed URL, or null for empty input
 */
export function normalizeProxyUrl(raw) {
  const trimmed = String(raw ?? "").trim();
  return trimmed || null;
}

/**
 * @param {string} url
 * @returns {"invalid"|"scheme"|null} an error code for the locale layer to
 *   word, or null when the URL is usable
 */
export function proxyUrlError(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    return "invalid";
  }
  if (!PROXY_SCHEMES.includes(parsed.protocol)) return "scheme";
  if (!parsed.hostname) return "invalid";
  return null;
}

/**
 * The displayable form: password replaced, everything else kept, because
 * "which proxy is this" is answered by scheme, user and host — never by the
 * password.
 *
 * @param {string|null|undefined} url
 * @returns {string|null}
 */
export function maskProxyUrl(url) {
  if (!url) return null;
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    // Never echo an unparseable value back — it may be a malformed URL with
    // the credentials in a position the masking above cannot find.
    return null;
  }
  if (parsed.password) parsed.password = "***";
  return parsed.toString();
}

export default {
  PROXY_SCHEMES,
  normalizeProxyUrl,
  proxyUrlError,
  maskProxyUrl,
};
