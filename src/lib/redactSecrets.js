/**
 * One decision about which keys hold a secret, for everything that persists or
 * renders a free-form object.
 *
 * The audit log is why this exists. It stored a copy of every mutating request
 * body and redacted a short list of **exact** key names, two levels deep — so
 * `currentPassword`, `newPassword`, `botToken`, `clientSecret` and
 * `privateKey` were all written to MongoDB in the clear, and any database dump
 * or backup archive carried them. `dto/audit.js` matched a wider pattern, but
 * only on the way out to the browser, which protects nobody who can read the
 * collection.
 *
 * Three properties matter, and none of them held before:
 *
 *  - **Substring, case-insensitive matching.** A list of exact names is a list
 *    of the fields somebody remembered; the next controller adds one.
 *  - **Depth.** The old scrubber stopped at two levels and returned the rest of
 *    the object verbatim, so `credentials.s3.secretAccessKey` was copied as-is.
 *  - **It runs before the write**, not before the render.
 *
 * Over-redaction is the intended failure mode. A field wrongly hidden costs an
 * operator one debugging detail; a field wrongly kept costs them a credential.
 */

/**
 * Substrings that make a key's value a secret. Deliberately broad: `key`
 * matches `apiKey` and `keyHash`, `pass` matches every spelling of password,
 * `private` matches `privateKeyEncrypted`.
 */
export const SECRET_KEY_PATTERN =
  /(pass|secret|token|key|auth|cookie|credential|session|signature|private|salt|hash|otp)/i;

export const REDACTED = "[redacted]";

const DEFAULT_MAX_DEPTH = 8;
const DEFAULT_MAX_STRING = 500;

/**
 * Arrays are summarized past this length. A campaign body carries up to 5,000
 * recipients, and the audit collection is capped at 50 MB total — copying one
 * such request whole would evict a meaningful share of the log's history to
 * record a list the campaign already stores.
 */
const DEFAULT_MAX_ARRAY = 20;

/**
 * Dropped rather than copied: a stored `__proto__` key is how a later deep
 * merge of an audit row pollutes `Object.prototype` for the whole process.
 */
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * @param {unknown} key
 * @returns {boolean}
 */
export function isSecretKey(key) {
  return SECRET_KEY_PATTERN.test(String(key));
}

/**
 * True for `{}` and for `Object.create(null)`, false for a Date, an ObjectId,
 * a Buffer or an Error — those are summarized rather than walked, or their
 * internals would replace the value with a shape nobody can read.
 *
 * @param {object} value
 * @returns {boolean}
 */
function isPlainObject(value) {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * @param {unknown} value
 * @param {number} depth
 * @param {{maxStringLength: number, maxArrayItems: number}} limits
 * @returns {unknown}
 */
function walk(value, depth, limits) {
  if (typeof value === "string") {
    return value.length > limits.maxStringLength
      ? `${value.slice(0, limits.maxStringLength)}…`
      : value;
  }
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (Buffer.isBuffer(value)) return `[buffer ${value.length}b]`;
  if (depth <= 0) return "[truncated]";
  if (Array.isArray(value)) {
    const kept = value
      .slice(0, limits.maxArrayItems)
      .map((item) => walk(item, depth - 1, limits));
    const dropped = value.length - kept.length;
    return dropped > 0 ? [...kept, `…and ${dropped} more`] : kept;
  }
  // An ObjectId, an Error, a class instance: keep what it prints as.
  if (!isPlainObject(value)) return String(value);

  const safe = {};
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    safe[key] = isSecretKey(key) ? REDACTED : walk(nested, depth - 1, limits);
  }
  return safe;
}

/**
 * Deep copy of `value` with every secret-looking key replaced by `[redacted]`,
 * and its long strings and long arrays trimmed.
 *
 * @param {unknown} value
 * @param {{maxDepth?: number, maxStringLength?: number, maxArrayItems?: number}} [options]
 * @returns {unknown}
 */
export function redactSecrets(value, options = {}) {
  const {
    maxDepth = DEFAULT_MAX_DEPTH,
    maxStringLength = DEFAULT_MAX_STRING,
    maxArrayItems = DEFAULT_MAX_ARRAY,
  } = options;
  return walk(value, maxDepth, { maxStringLength, maxArrayItems });
}

/**
 * Query parameters that are secret without looking it. Only `code`, and only
 * in a URL: it is OAuth's authorization code — exchangeable for the refresh
 * token this app stores for Google Drive — and `?code=` in a query string is
 * essentially never anything else. As an object key it would match
 * `statusCode`, `countryCode` and half the template fields, which is why the
 * general pattern does not carry it.
 */
const SECRET_QUERY_PARAM = /^code$/i;

/**
 * The same rule applied to a URL's query string.
 *
 * `details.query` was scrubbed while `url` kept the raw
 * `?token=…` beside it, which made the scrubbing decorative for anything sent
 * as a query parameter.
 *
 * @param {unknown} url
 * @returns {unknown}
 */
export function redactUrlSecrets(url) {
  if (typeof url !== "string") return url;
  const mark = url.indexOf("?");
  if (mark === -1) return url;

  const params = new URLSearchParams(url.slice(mark + 1));
  let changed = false;
  for (const key of [...params.keys()]) {
    if (!isSecretKey(key) && !SECRET_QUERY_PARAM.test(key)) continue;
    params.set(key, REDACTED);
    changed = true;
  }
  // Returned untouched when nothing matched, because URLSearchParams
  // re-encodes and would otherwise rewrite URLs it had no reason to.
  return changed ? `${url.slice(0, mark)}?${params}` : url;
}

export default {
  isSecretKey,
  redactSecrets,
  redactUrlSecrets,
  REDACTED,
  SECRET_KEY_PATTERN,
};
