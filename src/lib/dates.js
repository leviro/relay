/**
 * Date utilities — the single source of truth for date handling on the server.
 *
 * Every date that crosses a process boundary (HTTP response, Redis pub/sub
 * payload, BullMQ job data) goes through `toIso()` so the client always
 * receives either a valid ISO-8601 string or `null` — never `"Invalid Date"`,
 * never a raw `Date` that survived `JSON.stringify` by accident, and never a
 * WhatsApp epoch-seconds integer that the browser would read as 1970.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// WhatsApp (and a few Baileys payloads) report timestamps in whole seconds.
// Anything below this threshold as a "millisecond" value would be some time in
// 1970, so it is far more likely to be seconds since the epoch.
const SECONDS_UPPER_BOUND = 1e11;

/**
 * Parse anything date-ish into a valid `Date`, or `null`.
 *
 * Accepts `Date`, epoch milliseconds, epoch seconds, ISO strings, numeric
 * strings, Mongo extended-JSON (`{ $date }`) and Baileys `Long` objects.
 *
 * @param {unknown} value
 * @returns {Date|null}
 */
export function toDate(value) {
  if (value === null || value === undefined || value === "") return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value) || value === 0) return null;
    const ms = Math.abs(value) < SECONDS_UPPER_BOUND ? value * 1000 : value;
    const parsed = new Date(ms);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (typeof value === "bigint") return toDate(Number(value));

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    // Bare numeric strings are epochs, not "the year 1760000000".
    if (/^-?\d+$/.test(trimmed)) return toDate(Number(trimmed));
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (typeof value === "object") {
    // Mongo extended JSON and Baileys Long instances both survive here.
    if ("$date" in value) return toDate(value.$date);
    if (typeof value.toNumber === "function") return toDate(value.toNumber());
    if (typeof value.getTime === "function") {
      const ms = value.getTime();
      return Number.isFinite(ms) ? toDate(ms) : null;
    }
  }

  return null;
}

/**
 * @param {unknown} value
 * @returns {boolean} whether `value` parses to a real point in time
 */
export function isValidDate(value) {
  return toDate(value) !== null;
}

/**
 * Normalize to an ISO-8601 string, or `null` when the value is missing or
 * unparseable. This is what every DTO uses.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
export function toIso(value) {
  return toDate(value)?.toISOString() ?? null;
}

/**
 * Normalize to epoch milliseconds, or `null`.
 *
 * @param {unknown} value
 * @returns {number|null}
 */
export function toEpochMs(value) {
  return toDate(value)?.getTime() ?? null;
}

/**
 * The `YYYY-MM-DD` UTC calendar day of a value, or `null`.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
export function toIsoDay(value) {
  return toDate(value)?.toISOString().slice(0, 10) ?? null;
}

/**
 * Parse a value that must be a date — throws with a caller-supplied label
 * instead of silently persisting `Invalid Date` into MongoDB.
 *
 * @param {unknown} value
 * @param {string} label used in the thrown message
 * @returns {Date}
 */
export function requireDate(value, label = "date") {
  const parsed = toDate(value);
  if (!parsed) throw new Error(`Invalid ${label}`);
  return parsed;
}

/**
 * Parse an optional date: `null`/`undefined`/`""` pass through as `null`, but
 * a present-yet-unparseable value is an error rather than a silent `null`.
 *
 * @param {unknown} value
 * @param {string} label
 * @returns {Date|null}
 */
export function optionalDate(value, label = "date") {
  if (value === null || value === undefined || value === "") return null;
  return requireDate(value, label);
}

/**
 * @returns {string} the current time as ISO-8601
 */
export function nowIso() {
  return new Date().toISOString();
}

/**
 * @param {unknown} value
 * @param {number} ms
 * @returns {Date|null}
 */
export function addMs(value, ms) {
  const parsed = toDate(value);
  return parsed ? new Date(parsed.getTime() + ms) : null;
}

/**
 * @param {unknown} value
 * @param {number} days
 * @returns {Date|null}
 */
export function addDays(value, days) {
  return addMs(value, days * MS_PER_DAY);
}

/**
 * Whole hours elapsed between two values, or `null` if either is unparseable.
 *
 * @param {unknown} from
 * @param {unknown} to
 * @returns {number|null}
 */
export function hoursBetween(from, to) {
  const start = toDate(from);
  const end = toDate(to);
  if (!start || !end) return null;
  return (end.getTime() - start.getTime()) / (60 * 60 * 1000);
}

export default {
  toDate,
  isValidDate,
  toIso,
  toEpochMs,
  toIsoDay,
  requireDate,
  optionalDate,
  nowIso,
  addMs,
  addDays,
  hoursBetween,
};
