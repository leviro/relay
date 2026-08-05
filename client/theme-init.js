(function initializeColorTheme() {
  try {
    const saved = window.localStorage.getItem("wa-scheduler-theme");
    const theme =
      saved === "emerald" || saved === "night"
        ? saved
        : window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "night"
          : "emerald";
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme =
      theme === "night" ? "dark" : "light";
    const themeColor = document.querySelector('meta[name="theme-color"]');
    themeColor?.setAttribute(
      "content",
      theme === "night" ? "#111827" : "#059669",
    );
  } catch {
    document.documentElement.dataset.theme = "emerald";
  }
})();

(function initializeLocale() {
  // Runs before first paint, for the same reason the theme does: reading the
  // stored locale in an effect renders the app LTR and English first, then
  // flips — which in RTL is the entire layout jumping sides.
  try {
    const saved = window.localStorage.getItem("wa-scheduler-locale");
    const supported = { en: "ltr", ar: "rtl" };
    let locale = supported[saved] ? saved : null;

    if (!locale) {
      const candidates = navigator.languages || [navigator.language || "en"];
      for (let i = 0; i < candidates.length; i++) {
        const base = String(candidates[i]).toLowerCase().split("-")[0];
        if (supported[base]) {
          locale = base;
          break;
        }
      }
    }

    locale = locale || "en";
    document.documentElement.lang = locale;
    document.documentElement.dir = supported[locale];
  } catch {
    document.documentElement.lang = "en";
    document.documentElement.dir = "ltr";
  }
})();
