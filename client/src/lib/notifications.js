import { api, apiJson } from "./api.js";

/**
 * The browser half of the notification centre.
 *
 * Three layers, and only the first always works:
 *
 *  1. **The feed and the bell counter.** Server-sent over the socket this app
 *     already keeps open. No permission, no configuration, no Firebase.
 *  2. **Desktop popups.** The Notification API, once the operator grants
 *     permission. Works with a tab open; nothing to configure.
 *  3. **Push.** FCM, so a notification arrives with every tab closed. Needs the
 *     operator's own Firebase project; absent one, layers 1 and 2 are unaffected.
 *
 * Declining permission is not a degraded state — it only removes layer 2. The
 * bell still counts, which is the fallback the whole design leans on.
 */

const APP_NAME = "Leviro Relay";
const ICON = "/images/pwa-icon-192.png";

/** @returns {"default"|"granted"|"denied"|"unsupported"} */
export function permissionState() {
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}

/**
 * Ask once. Browsers only show the prompt in response to a gesture, so this is
 * called from a button, never on load — an unprompted permission dialog is the
 * fastest way to get permanently denied.
 *
 * @returns {Promise<string>} the resulting permission state
 */
export async function requestPermission() {
  if (typeof Notification === "undefined") return "unsupported";
  if (Notification.permission !== "default") return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/**
 * Show a desktop popup for a notification that just arrived.
 *
 * Deliberately not shown for every event while the operator is looking at the
 * page: with the tab visible only warnings and errors pop, because those are
 * the ones worth interrupting for. Everything else is already visible — the
 * bell count moves, and the page's own toasts cover what the operator just
 * did. With the tab hidden, everything pops.
 *
 * @param {{title: string, body: string, severity: string, type: string, link: string}} notification
 */
export function showDesktopNotification(notification) {
  if (permissionState() !== "granted") return;

  const loud =
    notification.severity === "error" || notification.severity === "warning";
  if (!document.hidden && !loud) return;

  try {
    const popup = new Notification(notification.title || APP_NAME, {
      body: notification.body || "",
      icon: ICON,
      badge: ICON,
      // One per type: ten failures leave one popup saying so, not ten.
      tag: notification.type || "leviro-relay",
      renotify: true,
      silent: false,
    });
    popup.onclick = () => {
      window.focus();
      if (notification.link) window.location.assign(notification.link);
      popup.close();
    };
  } catch {
    // Some browsers throw when constructing a Notification outside a service
    // worker (mobile Chrome). The bell already has it; nothing else to do.
  }
}

/* ------------------------------------------------------------------ push -- */

let pushStarted = false;

/**
 * Register this browser with FCM, if the operator configured a project.
 *
 * Everything here is best-effort and silent on failure: push is the optional
 * layer, and an operator without Firebase must never see an error about it.
 * The Firebase SDK is imported only at this point, so an install that never
 * configures push never downloads it.
 *
 * @param {{enabled: boolean, webConfig: object, vapidKey: string}} config
 */
export async function startPush(config) {
  if (pushStarted) return null;
  if (!config?.enabled || !config.vapidKey || !config.webConfig?.apiKey) {
    return null;
  }
  if (permissionState() !== "granted") return null;
  if (!("serviceWorker" in navigator)) return null;

  try {
    pushStarted = true;
    const [
      { initializeApp, getApps },
      { getMessaging, getToken, isSupported },
    ] = await Promise.all([
      import("firebase/app"),
      import("firebase/messaging"),
    ]);

    if (!(await isSupported())) return null;

    const app = getApps().length
      ? getApps()[0]
      : initializeApp(config.webConfig);

    // The app's own service worker handles the push event directly (see
    // public/sw.js), so Firebase is pointed at that registration rather than
    // being allowed to look for a second `firebase-messaging-sw.js`.
    const registration = await navigator.serviceWorker.ready;
    const token = await getToken(getMessaging(app), {
      vapidKey: config.vapidKey,
      serviceWorkerRegistration: registration,
    });
    if (!token) return null;

    await api("/notifications/push/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    return token;
  } catch {
    pushStarted = false;
    return null;
  }
}

/** The per-type switches and the browser push config. */
export function loadNotificationSettings() {
  return apiJson("/notifications/settings");
}
