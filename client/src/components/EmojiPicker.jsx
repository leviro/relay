import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "../lib/i18n.jsx";
import { currentLocale, LOCALE_CHANGE_EVENT } from "../lib/locale.js";
import { currentTheme, DARK_THEME, THEME_CHANGE_EVENT } from "../lib/theme.js";

/**
 * The emoji popover for the message editor.
 *
 * `emoji-picker-element` does the work: Emoji 17 data, skin tones, ZWJ
 * sequences (families, professions, flags), search, categories and a
 * frequently-used list, and it keeps the database in IndexedDB so the 430 KB
 * of names and tags is parsed once rather than on every open.
 *
 * **It renders with the device's own emoji font, and ships no artwork.** That
 * is the property that matters for a resold product: every emoji image set is
 * licensed, and Twemoji and OpenMoji require visible attribution wherever the
 * artwork appears. Here the only obligations are Apache-2.0 notices in the
 * distribution — see THIRD_PARTY_NOTICES.txt — and nothing is shown to the end
 * user. The library also hides emoji it detects the device cannot draw, so an
 * operator never picks something that arrives as an empty box.
 *
 * A web component in a React tree needs two things done by hand, and both are
 * why this wrapper exists rather than the element being dropped in inline:
 * `dataSource` and `i18n` are *properties*, not attributes, so they have to be
 * assigned to the node; and the module is imported on first open so its
 * definition and the database do not load for an operator who never opens it.
 *
 * @param {object} props
 * @param {(emoji: string) => void} props.onPick
 */
export default function EmojiPicker({ onPick }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const containerRef = useRef(null);
  const pickerRef = useRef(null);
  // Read on each render so a click always calls the current handler, without
  // the effect that wires the listener having to re-run.
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  // Defined once per document, but `customElements.define` throws on a second
  // call, so the module guards itself — this only awaits the same promise.
  useEffect(() => {
    if (!open || ready) return;
    let cancelled = false;
    import("emoji-picker-element/picker.js")
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch(() => {
        // The editor keeps working without a picker; a failed chunk must not
        // take the compose form down with it.
      });
    return () => {
      cancelled = true;
    };
  }, [open, ready]);

  const attach = useCallback((node) => {
    pickerRef.current = node;
    if (!node) return;

    // Self-hosted: there is no CDN in the CSP, and the dashboard is expected to
    // work on a LAN with no outbound internet.
    node.dataSource = "/emoji/en.json";
    node.skinToneEmoji = "\u{1F44D}";
    applyLocale(node);
    applyTheme(node);

    node.addEventListener("emoji-click", (event) => {
      const character = event.detail?.unicode;
      if (character) onPickRef.current?.(character);
    });
  }, []);

  // The picker carries its own translated chrome and its own light/dark
  // palette, neither of which follows the app on its own.
  useEffect(() => {
    const sync = () => {
      if (!pickerRef.current) return;
      applyLocale(pickerRef.current);
      applyTheme(pickerRef.current);
    };
    window.addEventListener(LOCALE_CHANGE_EVENT, sync);
    window.addEventListener(THEME_CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener(LOCALE_CHANGE_EVENT, sync);
      window.removeEventListener(THEME_CHANGE_EVENT, sync);
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      // `composedPath` rather than `contains`: a click inside the picker's
      // shadow root reports the host as its target, and anything relying on
      // the event's `target` alone would close the popover on every pick.
      if (event.composedPath().includes(containerRef.current)) return;
      setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        className="btn btn-ghost btn-xs btn-square"
        aria-label={t("editor.emoji")}
        aria-expanded={open}
        title={t("editor.emoji")}
        onClick={() => setOpen((current) => !current)}
      >
        <i className="fa-regular fa-face-smile" />
      </button>

      {open && (
        <div className="absolute end-0 top-full z-50 mt-1">
          {ready ? (
            <emoji-picker ref={attach} class="wa-emoji-picker" />
          ) : (
            <div className="flex h-64 w-72 items-center justify-center rounded-box border border-base-300 bg-base-100 shadow-xl">
              <span className="loading loading-spinner" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The picker's own chrome, in the operator's language.
 *
 * `emoji-picker-element-data` has no Arabic build, so the *search terms* stay
 * English even here — the library ships translations for its labels but not for
 * 1,900 emoji names. Translating the buttons and leaving the search English is
 * the honest half: an Arabic operator can still read every control.
 *
 * @param {HTMLElement} node
 */
async function applyLocale(node) {
  const locale = currentLocale();
  const arabic = locale === "ar";
  node.setAttribute("dir", arabic ? "rtl" : "ltr");
  node.setAttribute("locale", arabic ? "ar" : "en");

  try {
    // Always a real object, never `undefined`. The element reads
    // `i18n.regionLabel` while rendering, so clearing the property to fall back
    // to the default throws and leaves an empty picker with a working search
    // box — which looks like a data problem and is not one.
    const { default: strings } = arabic
      ? await import("emoji-picker-element/i18n/ar.js")
      : await import("emoji-picker-element/i18n/en.js");
    node.i18n = strings;
  } catch {
    // A missing translation chunk leaves whatever the element already had,
    // which is its built-in English — still a working picker.
  }
}

/**
 * @param {HTMLElement} node
 */
function applyTheme(node) {
  // The element follows `prefers-color-scheme` unless told otherwise, which is
  // the OS preference — not this app's theme toggle, which is what the operator
  // actually chose.
  const dark = currentTheme() === DARK_THEME;
  node.classList.toggle("dark", dark);
  node.classList.toggle("light", !dark);
}
