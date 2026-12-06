import brand from "../../../public/images/brand/colors.json";

export const LIGHT_THEME = "emerald";
export const DARK_THEME = "night";
export const THEME_STORAGE_KEY = "leviro-relay-theme";

/**
 * Where the theme lived before the rename, read once and migrated.
 *
 * A chosen theme is not a cache — silently resetting an operator to light
 * mode because the product's name changed is a visible regression for no
 * reason. The old key is deleted as it is copied, so this reads the fallback
 * exactly once per browser.
 */
const LEGACY_THEME_KEY = "wa-scheduler-theme";
export const THEME_CHANGE_EVENT = "wa:theme-change";

function storedTheme() {
  try {
    let theme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (theme === null) {
      theme = window.localStorage.getItem(LEGACY_THEME_KEY);
      if (theme !== null) {
        window.localStorage.setItem(THEME_STORAGE_KEY, theme);
        window.localStorage.removeItem(LEGACY_THEME_KEY);
      }
    }
    return [LIGHT_THEME, DARK_THEME].includes(theme) ? theme : null;
  } catch {
    return null;
  }
}

export function preferredTheme() {
  const saved = storedTheme();
  if (saved) return saved;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? DARK_THEME
    : LIGHT_THEME;
}

export function currentTheme() {
  const active = document.documentElement.dataset.theme;
  return [LIGHT_THEME, DARK_THEME].includes(active) ? active : preferredTheme();
}

export function syncBrowserThemeColor(theme) {
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute(
      "content",
      theme === DARK_THEME ? brand.themeColorDark : brand.themeColorLight,
    );
}

export function applyTheme(theme, { persist = true } = {}) {
  const nextTheme = theme === DARK_THEME ? DARK_THEME : LIGHT_THEME;
  document.documentElement.dataset.theme = nextTheme;
  document.documentElement.style.colorScheme =
    nextTheme === DARK_THEME ? "dark" : "light";
  syncBrowserThemeColor(nextTheme);

  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch {
      // Storage can be unavailable in privacy-restricted browser contexts.
    }
  }

  window.dispatchEvent(
    new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme: nextTheme } }),
  );
  return nextTheme;
}

export function initializeTheme() {
  return applyTheme(preferredTheme(), { persist: false });
}

export function hasSavedTheme() {
  return storedTheme() !== null;
}
