import { useEffect, useState } from "react";

import {
  applyTheme,
  currentTheme,
  DARK_THEME,
  hasSavedTheme,
  LIGHT_THEME,
  THEME_CHANGE_EVENT,
} from "../lib/theme.js";

export default function ThemeToggle({ compact = false, className = "" }) {
  const [theme, setTheme] = useState(currentTheme);
  const isDark = theme === DARK_THEME;

  useEffect(() => {
    const onThemeChange = (event) => setTheme(event.detail.theme);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemThemeChange = (event) => {
      if (!hasSavedTheme()) {
        applyTheme(event.matches ? DARK_THEME : LIGHT_THEME, {
          persist: false,
        });
      }
    };

    window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
    media.addEventListener?.("change", onSystemThemeChange);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
      media.removeEventListener?.("change", onSystemThemeChange);
    };
  }, []);

  return (
    <button
      type="button"
      className={`${compact ? "btn btn-ghost btn-circle" : "btn btn-ghost btn-sm w-full justify-start gap-3"} ${className}`.trim()}
      onClick={() => applyTheme(isDark ? LIGHT_THEME : DARK_THEME)}
      aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}
      aria-pressed={isDark}
      title={`Switch to ${isDark ? "light" : "dark"} mode`}
    >
      <i className={`fa-solid ${isDark ? "fa-sun" : "fa-moon"}`} />
      {!compact && <span>{isDark ? "Light mode" : "Dark mode"}</span>}
    </button>
  );
}
