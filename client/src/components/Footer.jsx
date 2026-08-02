import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { isStandalonePwa, requestPwaInstall } from "../lib/pwa.js";

function useOnlineStatus() {
  const [online, setOnline] = useState(() => window.navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return online;
}

export default function Footer({ compact = false }) {
  const online = useOnlineStatus();
  const [installed, setInstalled] = useState(isStandalonePwa);

  useEffect(() => {
    const handleInstalled = () => setInstalled(true);
    window.addEventListener("appinstalled", handleInstalled);
    return () => window.removeEventListener("appinstalled", handleInstalled);
  }, []);

  return (
    <footer
      className={`mt-auto border-t border-base-300 bg-base-100 text-base-content ${compact ? "" : "mobile-footer-offset"}`}
    >
      <div
        className={`mx-auto flex w-full max-w-7xl gap-4 px-4 py-5 sm:px-6 lg:px-8 ${compact ? "flex-col items-center text-center sm:flex-row sm:justify-between sm:text-left" : "flex-col md:flex-row md:items-center md:justify-between"}`}
      >
        <div className="flex items-center gap-3">
          <img
            src="/images/pwa-icon.svg"
            alt=""
            className="h-9 w-9 rounded-xl shadow-sm"
          />
          <div>
            <p className="text-sm font-semibold">WA Scheduler</p>
            <p className="text-xs text-base-content/55">
              Reliable scheduling from any screen.
            </p>
          </div>
        </div>

        {!compact && (
          <nav
            className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-base-content/65"
            aria-label="Footer navigation"
          >
            <Link className="link-hover" to="/">
              Dashboard
            </Link>
            <Link className="link-hover" to="/compose">
              Compose
            </Link>
            <Link className="link-hover" to="/calendar">
              Calendar
            </Link>
            <Link className="link-hover" to="/settings">
              Settings
            </Link>
          </nav>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2 md:justify-end">
          <span
            className={`badge badge-sm gap-1.5 ${online ? "badge-success" : "badge-warning"}`}
          >
            <span className="relative flex h-2 w-2">
              {online && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-50" />
              )}
              <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
            </span>
            {online ? "Online" : "Offline"}
          </span>
          {!installed && (
            <button
              type="button"
              className="btn btn-ghost btn-xs gap-1.5"
              onClick={requestPwaInstall}
            >
              <i className="fa-solid fa-download" />
              Install app
            </button>
          )}
        </div>
      </div>
      <div className="border-t border-base-200 px-4 py-3 text-center text-xs text-base-content/50">
        &copy; {new Date().getFullYear()} WA Scheduler. Self-hosted messaging
        operations.
      </div>
    </footer>
  );
}
