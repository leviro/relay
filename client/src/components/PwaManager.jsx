import { useCallback, useEffect, useRef, useState } from "react";

import { isStandalonePwa, PWA_INSTALL_EVENT } from "../lib/pwa.js";

const INSTALL_DISMISSED_KEY = "wa:pwa-install-dismissed";

function isAppleMobile() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

export default function PwaManager() {
  const [online, setOnline] = useState(() => window.navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [installDismissed, setInstallDismissed] = useState(
    () => window.sessionStorage.getItem(INSTALL_DISMISSED_KEY) === "1",
  );
  const [installed, setInstalled] = useState(isStandalonePwa);
  const [manualInstall, setManualInstall] = useState(false);
  const [notice, setNotice] = useState("");
  const [updateWorker, setUpdateWorker] = useState(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const reloadForUpdate = useRef(false);

  const installApp = useCallback(async () => {
    if (!installPrompt) {
      setManualInstall(true);
      return;
    }

    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
    setInstallDismissed(true);
  }, [installPrompt]);

  function dismissInstall() {
    window.sessionStorage.setItem(INSTALL_DISMISSED_KEY, "1");
    setInstallDismissed(true);
    setManualInstall(false);
  }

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

  useEffect(() => {
    const handleInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const handleInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setManualInstall(false);
      setNotice("WA Scheduler was installed successfully.");
    };
    const handleInstallRequest = () => {
      setInstallDismissed(false);
      if (installed) {
        setNotice("WA Scheduler is already installed on this device.");
      } else if (installPrompt) {
        installApp();
      } else {
        setManualInstall(true);
      }
    };

    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    window.addEventListener(PWA_INSTALL_EVENT, handleInstallRequest);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
      window.removeEventListener(PWA_INSTALL_EVENT, handleInstallRequest);
    };
  }, [installPrompt, installed, installApp]);

  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;

    let registration;
    const inspectWorker = (worker) => {
      if (!worker) return;
      const handleState = () => {
        if (
          worker.state === "installed" &&
          navigator.serviceWorker.controller
        ) {
          setUpdateWorker(worker);
          setUpdateDismissed(false);
        }
      };
      worker.addEventListener("statechange", handleState);
      handleState();
    };
    const handleControllerChange = () => {
      if (reloadForUpdate.current) window.location.reload();
    };
    const checkForUpdates = () => {
      if (document.visibilityState === "visible") registration?.update();
    };

    navigator.serviceWorker.addEventListener(
      "controllerchange",
      handleControllerChange,
    );
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((currentRegistration) => {
        registration = currentRegistration;
        if (registration.waiting) setUpdateWorker(registration.waiting);
        registration.addEventListener("updatefound", () => {
          inspectWorker(registration.installing);
        });
      })
      .catch(() => {});
    document.addEventListener("visibilitychange", checkForUpdates);

    return () => {
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        handleControllerChange,
      );
      document.removeEventListener("visibilitychange", checkForUpdates);
    };
  }, []);

  function applyUpdate() {
    if (!updateWorker) return;
    reloadForUpdate.current = true;
    updateWorker.postMessage({ type: "SKIP_WAITING" });
  }

  const showInstall = !installed && !installDismissed && Boolean(installPrompt);
  const showCard =
    (!updateDismissed && updateWorker) ||
    showInstall ||
    manualInstall ||
    notice;

  return (
    <>
      {!online && (
        <div
          className="offline-banner safe-area-top fixed inset-x-0 top-0 z-[70] flex min-h-10 items-center justify-center gap-2 bg-warning px-4 py-2 text-center text-sm font-semibold text-warning-content shadow-md"
          role="status"
          aria-live="polite"
        >
          <i className="fa-solid fa-cloud-arrow-down" />
          You are offline. Cached screens remain available; live data and
          changes need a connection.
        </div>
      )}

      {showCard && (
        <aside
          className="pwa-notice fixed inset-x-3 z-[60] rounded-2xl border border-base-300 bg-base-100 p-4 text-base-content shadow-2xl lg:inset-x-auto lg:right-4 lg:w-96"
          aria-live="polite"
        >
          {!updateDismissed && updateWorker ? (
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <i className="fa-solid fa-arrows-rotate" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">Update ready</h2>
                <p className="mt-1 text-sm text-base-content/65">
                  A newer WA Scheduler version is ready to use.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={applyUpdate}
                  >
                    Update now
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setUpdateDismissed(true)}
                  >
                    Later
                  </button>
                </div>
              </div>
            </div>
          ) : manualInstall ? (
            <div className="flex items-start gap-3">
              <img
                src="/images/pwa-icon.svg"
                alt=""
                className="h-10 w-10 shrink-0 rounded-xl"
              />
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">Install WA Scheduler</h2>
                <p className="mt-1 text-sm text-base-content/65">
                  {isAppleMobile()
                    ? "In Safari, tap Share, then choose Add to Home Screen."
                    : "Open your browser menu and choose Install app or Add to Home screen. HTTPS or localhost is required."}
                </p>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm mt-2"
                  onClick={dismissInstall}
                >
                  Got it
                </button>
              </div>
            </div>
          ) : notice ? (
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-success/10 text-success">
                <i className="fa-solid fa-circle-check" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{notice}</p>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs mt-2"
                  onClick={() => setNotice("")}
                >
                  Dismiss
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3">
              <img
                src="/images/pwa-icon.svg"
                alt=""
                className="h-10 w-10 shrink-0 rounded-xl"
              />
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">Install WA Scheduler</h2>
                <p className="mt-1 text-sm text-base-content/65">
                  Add it to this device for a standalone, offline-ready app
                  shell.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={installApp}
                  >
                    <i className="fa-solid fa-download" />
                    Install
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={dismissInstall}
                  >
                    Not now
                  </button>
                </div>
              </div>
            </div>
          )}
        </aside>
      )}
    </>
  );
}
