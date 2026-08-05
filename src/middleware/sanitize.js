/**
 * Request body hardening.
 *
 * This middleware used to HTML-escape every string in every request body,
 * which is the wrong layer and actively corrupted stored data. Escaping is an
 * **output** concern: the same record is rendered into a React tree, a
 * WhatsApp message, a Telegram MarkdownV2 payload, a `.tar.gz` manifest and a
 * JSON API response, and each of those wants different treatment — see
 * `references/security.md` ("Sanitize on output, not (only) on input").
 *
 * Escaping on the way in instead meant every backtick was stored as `&#x60;`,
 * so ```` ```code``` ```` stopped being code; every `/` became `&#x2F;`, which
 * mangles cron expressions and the `{{YYYY}}/{{MM}}` backup path templates;
 * and every `=` became `&#x3D;`, which breaks the base64 padding on a stored
 * secret access key. None of it bought any safety: the app server-renders no
 * HTML, React escapes by default, and the single `dangerouslySetInnerHTML`
 * sink (`toPreviewHtml`) escapes each text node itself as it builds markup.
 *
 * What this layer legitimately owns is the *shape* of the object, not the text
 * inside it: keys MongoDB would read as query operators, and keys that pollute
 * `Object.prototype` on a merge. Both are structural, both are unambiguously
 * never legitimate in a request body, and neither can be caught downstream by
 * escaping.
 */

import { createLogger } from "../lib/logger.js";

const logger = createLogger("sanitize-middleware");

/** HTML entities, for the callers that genuinely emit HTML. */
const HTML_ENTITIES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#x27;",
  "/": "&#x2F;",
  "`": "&#x60;",
  "=": "&#x3D;",
};

/**
 * Escape HTML special characters.
 *
 * Kept as a utility for output that really is HTML. Do **not** reintroduce it
 * as request middleware — see the note at the top of this file.
 *
 * @param {unknown} str
 * @returns {unknown} the escaped string, or the input unchanged if not a string
 */
export function escapeHtml(str) {
  if (typeof str !== "string") return str;
  return str.replace(/[&<>"'`=/]/g, (char) => HTML_ENTITIES[char]);
}

/** Keys that let a request body reach into `Object.prototype`. */
const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * A key MongoDB would interpret rather than match.
 *
 * `$gt`/`$ne`/`$where` turn `findOne({ token })` into
 * `findOne({ token: { $ne: null } })` — the classic auth bypass. A dotted key
 * reaches into a subdocument the caller was never handed.
 *
 * @param {string} key
 * @returns {boolean}
 */
function isOperatorKey(key) {
  return key.startsWith("$") || key.includes(".");
}

/**
 * Recursively drop operator and prototype keys. Values are left exactly as the
 * client sent them — that is the whole point.
 *
 * @template T
 * @param {T} value
 * @param {{dropped: string[]}} [report] collects what was removed, for logging
 * @returns {T}
 */
export function stripOperatorKeys(value, report = { dropped: [] }) {
  if (Array.isArray(value)) {
    return value.map((entry) => stripOperatorKeys(entry, report));
  }

  if (value === null || typeof value !== "object") return value;
  // Dates, Buffers and the like are values, not plain objects to walk into.
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;

  const cleaned = {};
  for (const [key, entry] of Object.entries(value)) {
    if (PROTOTYPE_KEYS.has(key) || isOperatorKey(key)) {
      report.dropped.push(key);
      continue;
    }
    cleaned[key] = stripOperatorKeys(entry, report);
  }
  return cleaned;
}

/**
 * Middleware: reject MongoDB operator and prototype-pollution keys in the body.
 *
 * Defence in depth only. The real defence is validating input into typed values
 * before it reaches a query, which is what the Zod schemas in `validation.js`
 * do — a `z.string()` makes operator injection structurally impossible.
 */
export function sanitizeBody() {
  return (req, _res, next) => {
    if (req.body && typeof req.body === "object") {
      const report = { dropped: [] };
      req.body = stripOperatorKeys(req.body, report);
      if (report.dropped.length > 0) {
        logger.warn(
          { keys: report.dropped, path: req.path },
          "Dropped operator-like keys from request body",
        );
      }
    }
    next();
  };
}

/**
 * Middleware: the same treatment for query parameters.
 */
export function sanitizeQuery() {
  return (req, _res, next) => {
    if (req.query && typeof req.query === "object") {
      // Express 5 exposes req.query as a getter. Define a request-local value
      // instead of assigning to the getter directly.
      Object.defineProperty(req, "query", {
        configurable: true,
        enumerable: true,
        writable: true,
        value: stripOperatorKeys(req.query),
      });
    }
    next();
  };
}

export default {
  escapeHtml,
  stripOperatorKeys,
  sanitizeBody,
  sanitizeQuery,
};
