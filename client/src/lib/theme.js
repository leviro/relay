export const LIGHT_THEME = "emerald";
export const DARK_THEME = "night";
export const THEME_STORAGE_KEY = "wa-scheduler-theme";
export const THEME_CHANGE_EVENT = "wa:theme-change";

function storedTheme() {
  try {
    const theme = window.localStorage.getItem(THEME_STORAGE_KEY);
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

export function applyTheme(theme, { persist = true } = {}) {
  const nextTheme = theme === DARK_THEME ? DARK_THEME : LIGHT_THEME;
  document.documentElement.dataset.theme = nextTheme;
  document.documentElement.style.colorScheme =
    nextTheme === DARK_THEME ? "dark" : "light";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", nextTheme === DARK_THEME ? "#111827" : "#059669");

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
