export const PWA_INSTALL_EVENT = "wa:pwa-install-requested";

export function isStandalonePwa() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

export function requestPwaInstall() {
  window.dispatchEvent(new Event(PWA_INSTALL_EVENT));
}
