import { createContext, useContext, useEffect, useMemo, useState } from "react";
import ar from "../locales/ar.js";
import en from "../locales/en.js";
import {
  applyLocale,
  currentLocale,
  DEFAULT_LOCALE,
  intlSettings,
  LOCALE_CHANGE_EVENT,
  LOCALES,
} from "./locale.js";

/**
 * A small translation layer, rather than `react-i18next`.
 *
 * The library brings a plugin system, backends, namespaces and lazy loading —
 * none of which apply to a two-locale admin panel whose catalogues are a few
 * kilobytes and ship in the bundle anyway. What is actually needed is key
 * lookup, `{placeholder}` interpolation, plural selection, and a fallback; that
 * is the ~80 lines below, and it matches how the rest of this codebase handles
 * small well-understood problems (see `lib/tarStream.js`, `storage/s3Client.js`).
 *
 * **Missing keys fall back to English, then to the key itself.** That is the
 * property that makes incremental translation safe: a page that has not been
 * localised yet renders in English rather than showing `pages.foo.title` to a
 * user, so partial coverage is a smaller feature rather than a broken one.
 */

const CATALOGUES = { en, ar };

const I18nContext = createContext(null);

/**
 * Walk a dotted key path into a catalogue.
 *
 * @param {object} catalogue
 * @param {string} key
 * @returns {string|undefined}
 */
function lookup(catalogue, key) {
  let node = catalogue;
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = node[part];
  }
  return typeof node === "string" ? node : undefined;
}

/**
 * Replace `{name}` placeholders.
 *
 * Values are substituted as plain strings and the result is rendered as a text
 * node by React, so there is no markup path here and nothing to escape.
 *
 * @param {string} template
 * @param {Record<string, unknown>} values
 * @returns {string}
 */
function interpolate(template, values) {
  if (!values) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(values, name) ? String(values[name]) : match,
  );
}

/**
 * Pick the plural form for a count.
 *
 * Arabic has six plural categories (zero, one, two, few, many, other) against
 * English's two, which is exactly why this goes through `Intl.PluralRules`
 * rather than a `count === 1 ? a : b` ternary — that ternary is wrong in
 * Arabic for 2, for 3–10, and for 11–99.
 *
 * A catalogue entry opts in by being an object of categories:
 * `{ one: "{count} message", other: "{count} messages" }`.
 *
 * @param {object} catalogue
 * @param {string} key
 * @param {number} count
 * @param {string} tag
 * @returns {string|undefined}
 */
function pluralize(catalogue, key, count, tag) {
  let node = catalogue;
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = node[part];
  }
  if (node === null || typeof node !== "object") return undefined;

  const category = new Intl.PluralRules(tag).select(count);
  return node[category] ?? node.other ?? node.one;
}

/**
 * Build a `t()` bound to one locale.
 *
 * Split out of the provider so non-React modules — `lib/date.js`, which is
 * imported by plain helpers as well as components — can translate the handful
 * of words they emit without a hook.
 *
 * @param {string} locale
 * @returns {(key: string, values?: Record<string, unknown> & {defaultValue?: string}) => string}
 */
export function createTranslator(locale) {
  const settings = intlSettings(locale);
  const catalogue = CATALOGUES[locale] ?? CATALOGUES[DEFAULT_LOCALE];
  const fallback = CATALOGUES[DEFAULT_LOCALE];

  return (key, values) => {
    // A numeric `count` *offers* plural selection; it does not demand it. Every
    // resolution — plural then flat, active locale then English — is tried in
    // turn, so passing `{ count }` to an entry that is a plain string (very
    // common: "{count} selected" needs no plural in English) still renders the
    // string instead of falling through to the raw key.
    const template =
      (typeof values?.count === "number"
        ? (pluralize(catalogue, key, values.count, settings.tag) ??
          pluralize(fallback, key, values.count, "en"))
        : undefined) ??
      lookup(catalogue, key) ??
      lookup(fallback, key);

    // `defaultValue` is for keys built from server data — a message type, a
    // recurrence, a backup provider. The catalogue covers the values the app
    // knows about; anything new the API starts returning renders as the raw
    // value rather than as `messageType.sticker`.
    //
    // Without it the key itself is the last resort: visible enough to be
    // noticed in review, harmless enough not to break the page.
    return interpolate(template ?? values?.defaultValue ?? key, values);
  };
}

/**
 * Translate against whatever locale is currently applied to `<html>`.
 *
 * For module-level helpers only. Components must use `useTranslation()`, which
 * re-renders on a language switch; this function is read once per call and has
 * no way to notify React.
 *
 * @param {string} key
 * @param {Record<string, unknown>} [values]
 * @returns {string}
 */
export function translate(key, values) {
  return createTranslator(currentLocale())(key, values);
}

/**
 * @param {object} props
 * @param {import("react").ReactNode} props.children
 */
export function I18nProvider({ children }) {
  const [locale, setLocale] = useState(() => currentLocale());

  // The switcher writes to `<html>` and announces; anything else rendering a
  // language control stays in step without prop drilling.
  useEffect(() => {
    const onChange = (event) => setLocale(event.detail.locale);
    window.addEventListener(LOCALE_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(LOCALE_CHANGE_EVENT, onChange);
  }, []);

  const value = useMemo(() => {
    const settings = intlSettings(locale);

    return {
      t: createTranslator(locale),
      locale,
      dir: settings.dir,
      isRtl: settings.dir === "rtl",
      tag: settings.tag,
      numberingSystem: settings.numberingSystem,
      setLocale: (next) => applyLocale(next),
      locales: LOCALES,
    };
  }, [locale]);

  return <I18nContext value={value}>{children}</I18nContext>;
}

/**
 * @returns {{
 *   t: (key: string, values?: Record<string, unknown>) => string,
 *   locale: string,
 *   dir: "ltr"|"rtl",
 *   isRtl: boolean,
 *   tag: string,
 *   setLocale: (locale: string) => void,
 *   locales: typeof LOCALES,
 * }}
 */
export function useTranslation() {
  const value = useContext(I18nContext);
  if (!value) {
    throw new Error("useTranslation must be used inside <I18nProvider>");
  }
  return value;
}

export default { I18nProvider, useTranslation, translate };
