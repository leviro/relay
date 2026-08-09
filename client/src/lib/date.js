/**
 * Date formatting — the single source of truth for dates in the SPA.
 *
 * Every page used to call `new Date(value).toLocaleString()` directly, which
 * renders the literal string "Invalid Date" whenever the field is missing,
 * `null`, an epoch-seconds number, or named differently than the page expected
 * (`created_at` vs `createdAt`). These helpers parse defensively and fall back
 * to an em dash so a missing date never looks like a bug.
 *
 * They are also the app's only `Intl` call sites for dates and numbers, so the
 * active locale is read here rather than passed down through every component:
 * `Intl` is given an explicit tag and numbering system from `locale.js` instead
 * of `undefined`, which would otherwise resolve to the browser's language and
 * render an Arabic UI with English month names (or Eastern Arabic digits in a
 * column of phone numbers).
 */

import { translate } from "./i18n.jsx";
import { intlSettings } from "./locale.js";

/** Rendered in place of a date that is missing or unparseable. */
export const EMPTY_DATE = "—";

// WhatsApp timestamps arrive in whole seconds; treat small numbers as seconds.
const SECONDS_UPPER_BOUND = 1e11;

/**
 * Parse anything date-ish into a valid `Date`, or `null`.
 *
 * @param {unknown} value
 * @returns {Date|null}
 */
export function parseDate(value) {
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

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^-?\d+$/.test(trimmed)) return parseDate(Number(trimmed));
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (typeof value === "object" && "$date" in value)
    return parseDate(value.$date);

  return null;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidDate(value) {
  return parseDate(value) !== null;
}

function format(value, options, fallback) {
  const parsed = parseDate(value);
  if (!parsed) return fallback;
  const { tag, numberingSystem } = intlSettings();
  try {
    return new Intl.DateTimeFormat(tag, { ...options, numberingSystem }).format(
      parsed,
    );
  } catch {
    return parsed.toISOString();
  }
}

/** e.g. "2 Aug 2026, 14:05" */
export function formatDateTime(value, fallback = EMPTY_DATE) {
  return format(
    value,
    {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    },
    fallback,
  );
}

/** e.g. "2 Aug 2026" */
export function formatDate(value, fallback = EMPTY_DATE) {
  return format(
    value,
    { year: "numeric", month: "short", day: "numeric" },
    fallback,
  );
}

/** e.g. "14:05" */
export function formatTime(value, fallback = EMPTY_DATE) {
  return format(value, { hour: "2-digit", minute: "2-digit" }, fallback);
}

/** e.g. "Sunday, 2 August" — used for calendar day headings. */
export function formatDayHeading(value, fallback = EMPTY_DATE) {
  return format(
    value,
    { weekday: "long", month: "long", day: "numeric" },
    fallback,
  );
}

/** e.g. "Sun, 2 Aug" — compact day label for lists. */
export function formatDayShort(value, fallback = EMPTY_DATE) {
  return format(
    value,
    { weekday: "short", month: "short", day: "numeric" },
    fallback,
  );
}

const RELATIVE_UNITS = [
  ["year", 365 * 24 * 60 * 60 * 1000],
  ["month", 30 * 24 * 60 * 60 * 1000],
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
  ["second", 1000],
];

/**
 * e.g. "in 3 hours" / "5 minutes ago". Falls back to the absolute date when
 * `Intl.RelativeTimeFormat` is unavailable.
 *
 * @param {unknown} value
 * @param {string} [fallback]
 * @returns {string}
 */
export function formatRelative(value, fallback = EMPTY_DATE) {
  const parsed = parseDate(value);
  if (!parsed) return fallback;

  const deltaMs = parsed.getTime() - Date.now();
  if (Math.abs(deltaMs) < 30_000) return translate("common.justNow");

  const { tag, numberingSystem } = intlSettings();
  try {
    const formatter = new Intl.RelativeTimeFormat(tag, {
      numeric: "auto",
      numberingSystem,
    });
    for (const [unit, unitMs] of RELATIVE_UNITS) {
      if (Math.abs(deltaMs) >= unitMs || unit === "second") {
        return formatter.format(Math.round(deltaMs / unitMs), unit);
      }
    }
  } catch {
    /* fall through to the absolute rendering */
  }
  return formatDateTime(parsed, fallback);
}

/**
 * Value for an `<input type="datetime-local">`, which needs local wall-clock
 * time in `YYYY-MM-DDTHH:mm` — never a UTC ISO string.
 *
 * @param {unknown} value
 * @returns {string} empty string when unparseable, so the input stays blank
 */
export function toDateTimeLocalValue(value) {
  const parsed = parseDate(value);
  if (!parsed) return "";
  const offsetMs = parsed.getTimezoneOffset() * 60_000;
  return new Date(parsed.getTime() - offsetMs).toISOString().slice(0, 16);
}

/**
 * `YYYY-MM-DD` in local time — matches the day keys the scheduler API returns.
 *
 * @param {unknown} value
 * @returns {string} empty string when unparseable
 */
export function toDayKey(value) {
  const parsed = parseDate(value);
  if (!parsed) return "";
  const offsetMs = parsed.getTimezoneOffset() * 60_000;
  return new Date(parsed.getTime() - offsetMs).toISOString().slice(0, 10);
}

/**
 * Locale-aware integer formatting with a safe fallback for non-numbers.
 *
 * @param {unknown} value
 * @param {string} [fallback]
 * @returns {string}
 */
export function formatCount(value, fallback = "0") {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  const { tag, numberingSystem } = intlSettings();
  return new Intl.NumberFormat(tag, { numberingSystem }).format(numeric);
}

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"];

/**
 * A file size a person can read.
 *
 * The unit stays in Latin script in both locales, like every other identifier
 * in this app; the number goes through `Intl` so the decimal separator is the
 * locale's own.
 *
 * @param {unknown} bytes
 * @param {string} [fallback]
 * @returns {string}
 */
export function formatBytes(bytes, fallback = EMPTY_DATE) {
  const numeric = Number(bytes);
  if (!Number.isFinite(numeric) || numeric < 0) return fallback;
  const index =
    numeric === 0
      ? 0
      : Math.min(
          Math.floor(Math.log(numeric) / Math.log(1024)),
          BYTE_UNITS.length - 1,
        );
  const { tag, numberingSystem } = intlSettings();
  const scaled = new Intl.NumberFormat(tag, {
    numberingSystem,
    maximumFractionDigits: index === 0 ? 0 : 1,
  }).format(numeric / 1024 ** index);
  return `${scaled} ${BYTE_UNITS[index]}`;
}
