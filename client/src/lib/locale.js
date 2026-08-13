/**
 * Locale selection and persistence.
 *
 * Deliberately the same shape as `theme.js` — read a stored preference, fall
 * back to the browser's, apply it to `<html>`, persist it, announce it — so
 * the two settings behave identically and the blocking init script in
 * `theme-init.js` can handle both the same way.
 *
 * Direction is a property of the locale, not a separate setting: there is no
 * such thing as an RTL English UI here, and letting them drift apart is how
 * you get a half-mirrored layout.
 */

export const LOCALE_STORAGE_KEY = "leviro-relay-locale";

/**
 * Where the locale lived before the rename. Migrated like the theme, and for
 * a stronger reason: resetting it drops an Arabic operator into an English,
 * left-to-right UI on the upgrade that renames the product.
 */
export const LEGACY_LOCALE_KEY = "wa-scheduler-locale";
export const LOCALE_CHANGE_EVENT = "wa:locale-change";

/**
 * The locales the app ships. `dir` drives `<html dir>`, which is what makes
 * every logical CSS property (`ms-*`, `ps-*`, `start-*`) flip.
 *
 * `numberingSystem` is stated explicitly rather than left to the locale
 * default: Arabic's CLDR default in some environments is Eastern Arabic
 * digits (٠١٢٣), and a scheduler full of phone numbers, chat ids and message
 * counts is far easier to read — and to compare against WhatsApp itself —
 * with Latin digits. `Intl` is told once here instead of every call site
 * mapping digits by hand.
 */
export const LOCALES = {
  en: {
    code: "en",
    tag: "en",
    dir: "ltr",
    label: "English",
    nativeLabel: "English",
    numberingSystem: "latn",
  },
  ar: {
    code: "ar",
    tag: "ar-EG",
    dir: "rtl",
    label: "Arabic",
    nativeLabel: "العربية",
    numberingSystem: "latn",
  },
};

export const DEFAULT_LOCALE = "en";

/** @type {string[]} */
export const LOCALE_CODES = Object.keys(LOCALES);

/**
 * @param {unknown} code
 * @returns {boolean}
 */
export function isSupportedLocale(code) {
  return typeof code === "string" && Object.hasOwn(LOCALES, code);
}

/**
 * @returns {string|null}
 */
function storedLocale() {
  try {
    let saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === null) {
      saved = window.localStorage.getItem(LEGACY_LOCALE_KEY);
      if (saved !== null) {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, saved);
        window.localStorage.removeItem(LEGACY_LOCALE_KEY);
      }
    }
    return isSupportedLocale(saved) ? saved : null;
  } catch {
    return null;
  }
}

/**
 * The locale to use when nothing has been chosen: the first browser language
 * whose base tag the app ships, so an `ar-SA` visitor lands on Arabic.
 *
 * @returns {string}
 */
export function preferredLocale() {
  const saved = storedLocale();
  if (saved) return saved;

  const candidates = navigator?.languages?.length
    ? navigator.languages
    : [navigator?.language].filter(Boolean);

  for (const candidate of candidates) {
    const base = String(candidate).toLowerCase().split("-")[0];
    if (isSupportedLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}

/**
 * @returns {string}
 */
export function currentLocale() {
  const active = document.documentElement.lang;
  return isSupportedLocale(active) ? active : preferredLocale();
}

/**
 * Apply a locale to the document.
 *
 * `lang` and `dir` go on `<html>` rather than a wrapper element: some browser
 * behaviour (form control direction, spellcheck language, the scrollbar side)
 * keys off the root and nothing else.
 *
 * @param {string} code
 * @param {{persist?: boolean}} [options]
 * @returns {string} the locale actually applied
 */
export function applyLocale(code, { persist = true } = {}) {
  const next = isSupportedLocale(code) ? code : DEFAULT_LOCALE;
  const locale = LOCALES[next];

  document.documentElement.lang = next;
  document.documentElement.dir = locale.dir;

  if (persist) {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable in privacy-restricted browser contexts.
    }
  }

  window.dispatchEvent(
    new CustomEvent(LOCALE_CHANGE_EVENT, { detail: { locale: next } }),
  );
  return next;
}

/**
 * @returns {string}
 */
export function initializeLocale() {
  return applyLocale(preferredLocale(), { persist: false });
}

/**
 * The BCP-47 tag and options to hand `Intl`. Kept in one place so dates,
 * numbers and relative times all agree about the numbering system.
 *
 * @param {string} [code]
 * @returns {{tag: string, numberingSystem: string, dir: "ltr"|"rtl"}}
 */
export function intlSettings(code = currentLocale()) {
  const locale = LOCALES[code] ?? LOCALES[DEFAULT_LOCALE];
  return {
    tag: locale.tag,
    numberingSystem: locale.numberingSystem,
    dir: locale.dir,
  };
}

export function hasSavedLocale() {
  return storedLocale() !== null;
}
