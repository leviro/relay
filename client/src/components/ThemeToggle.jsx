import { useEffect, useState } from "react";

import { useTranslation } from "../lib/i18n.jsx";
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
  const { t } = useTranslation();
  const isDark = theme === DARK_THEME;
  const label = t(isDark ? "theme.switchToLight" : "theme.switchToDark");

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
      aria-label={label}
      aria-pressed={isDark}
      title={label}
    >
      <i className={`fa-solid ${isDark ? "fa-sun" : "fa-moon"}`} />
      {!compact && <span>{t(isDark ? "theme.light" : "theme.dark")}</span>}
    </button>
  );
}
