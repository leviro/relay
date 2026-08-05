import { useCallback, useEffect, useRef, useState } from "react";

import { useTranslation } from "../lib/i18n.jsx";
import { isStandalonePwa, PWA_INSTALL_EVENT } from "../lib/pwa.js";

const INSTALL_DISMISSED_KEY = "wa:pwa-install-dismissed";

function isAppleMobile() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

export default function PwaManager() {
  const { t } = useTranslation();
  const [online, setOnline] = useState(() => window.navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [installDismissed, setInstallDismissed] = useState(
    () => window.sessionStorage.getItem(INSTALL_DISMISSED_KEY) === "1",
  );
  const [installed, setInstalled] = useState(isStandalonePwa);
  const [manualInstall, setManualInstall] = useState(false);
  // A catalogue *key*, not a sentence: a notice raised before a language
  // switch has to re-render in the new language, and a string captured in
  // state cannot.
  const [noticeKey, setNoticeKey] = useState("");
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
      setNoticeKey("pwa.installed");
    };
    const handleInstallRequest = () => {
      setInstallDismissed(false);
      if (installed) {
        setNoticeKey("pwa.alreadyInstalled");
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
    noticeKey;

  return (
    <>
      {!online && (
        <div
          className="offline-banner safe-area-top fixed inset-x-0 top-0 z-[70] flex min-h-10 items-center justify-center gap-2 bg-warning px-4 py-2 text-center text-sm font-semibold text-warning-content shadow-md"
          role="status"
          aria-live="polite"
        >
          <i className="fa-solid fa-cloud-arrow-down" />
          {t("pwa.offline")}
        </div>
      )}

      {showCard && (
        <aside
          className="pwa-notice fixed inset-x-3 z-[60] rounded-2xl border border-base-300 bg-base-100 p-4 text-base-content shadow-2xl lg:inset-x-auto lg:end-4 lg:w-96"
          aria-live="polite"
        >
          {!updateDismissed && updateWorker ? (
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <i className="fa-solid fa-arrows-rotate" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">{t("pwa.updateReady")}</h2>
                <p className="mt-1 text-sm text-base-content/65">
                  {t("pwa.updateBody")}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={applyUpdate}
                  >
                    {t("pwa.updateNow")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setUpdateDismissed(true)}
                  >
                    {t("pwa.later")}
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
                <h2 className="font-semibold">{t("pwa.installTitle")}</h2>
                <p className="mt-1 text-sm text-base-content/65">
                  {isAppleMobile()
                    ? t("pwa.installStepsApple")
                    : t("pwa.installSteps")}
                </p>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm mt-2"
                  onClick={dismissInstall}
                >
                  {t("pwa.gotIt")}
                </button>
              </div>
            </div>
          ) : noticeKey ? (
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-success/10 text-success">
                <i className="fa-solid fa-circle-check" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{t(noticeKey)}</p>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs mt-2"
                  onClick={() => setNoticeKey("")}
                >
                  {t("common.dismiss")}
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
                <h2 className="font-semibold">{t("pwa.installTitle")}</h2>
                <p className="mt-1 text-sm text-base-content/65">
                  {t("pwa.installBody")}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={installApp}
                  >
                    <i className="fa-solid fa-download" />
                    {t("pwa.install")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={dismissInstall}
                  >
                    {t("pwa.notNow")}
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
