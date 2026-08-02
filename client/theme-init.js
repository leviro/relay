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
