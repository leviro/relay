import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App.jsx";
import { I18nProvider } from "./lib/i18n.jsx";
import { initializeLocale } from "./lib/locale.js";
import { initializeTheme } from "./lib/theme.js";
import "./styles.css";

initializeTheme();
// `theme-init.js` already set lang/dir before paint; this re-applies the same
// resolution so the React tree and the document agree even if that script was
// blocked or the app is mounted somewhere without it.
initializeLocale();

// The emoji set the operator chose, if any. Reads IndexedDB rather than the
// network, so an installation with no set picked costs nothing — and one with
// a set picked costs no request. Deliberately after first paint: emoji are the
// last thing that should hold up the shell.
window.requestIdleCallback?.(() => {
  import("./lib/emojiFont.js")
    .then((module) => module.applyInstalledFont())
    .catch(() => {});
}) ??
  setTimeout(() => {
    import("./lib/emojiFont.js")
      .then((module) => module.applyInstalledFont())
      .catch(() => {});
  }, 1000);

function loadIconStyles() {
  import("./icons.css").catch(() => {});
}

// Icons are decorative/supporting content. Fetch their large glyph stylesheet
// immediately after the first paint instead of blocking the application shell.
window.requestAnimationFrame(() => {
  window.requestAnimationFrame(loadIconStyles);
});

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
