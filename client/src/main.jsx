import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App.jsx";
import { initializeTheme } from "./lib/theme.js";
import "./styles.css";

initializeTheme();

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
    <App />
  </StrictMode>,
);
