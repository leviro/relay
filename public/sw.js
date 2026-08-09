const CACHE_PREFIX = "wa-scheduler";
const CACHE_VERSION = "v4";
const SHELL_CACHE = `${CACHE_PREFIX}-shell-${CACHE_VERSION}`;
const ASSET_CACHE = `${CACHE_PREFIX}-assets-${CACHE_VERSION}`;
const APP_SHELL = "/app/index.html";
const PRECACHE_URLS = [
  APP_SHELL,
  "/manifest.webmanifest",
  "/images/pwa-icon.svg",
  "/images/pwa-icon-192.png",
  "/images/pwa-icon-512.png",
  "/apple-touch-icon.png",
];

const NETWORK_ONLY_PREFIXES = ["/api/", "/socket.io/", "/uploads/"];

async function cacheAvailableShell() {
  const cache = await caches.open(SHELL_CACHE);
  await Promise.allSettled(
    PRECACHE_URLS.map(async (url) => {
      const response = await fetch(new Request(url, { cache: "reload" }));
      if (response.ok) await cache.put(url, response);
    }),
  );
}

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put(APP_SHELL, response.clone());
    }
    return response;
  } catch {
    return (
      (await caches.match(APP_SHELL)) ||
      new Response(
        "WA Scheduler is offline. Reconnect once to prepare the application shell.",
        {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        },
      )
    );
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    const cache = await caches.open(ASSET_CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cached = await caches.match(request);
  const network = fetch(request)
    .then(async (response) => {
      if (response.ok && response.type === "basic") {
        const cache = await caches.open(ASSET_CACHE);
        await cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);

  return cached || network || Response.error();
}

self.addEventListener("install", (event) => {
  event.waitUntil(cacheAvailableShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter(
              (name) =>
                name.startsWith(`${CACHE_PREFIX}-`) &&
                ![SHELL_CACHE, ASSET_CACHE].includes(name),
            )
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NETWORK_ONLY_PREFIXES.some((prefix) => url.pathname.startsWith(prefix)))
    return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (url.pathname.startsWith("/app/assets/")) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (
    url.pathname.startsWith("/css/") ||
    url.pathname.startsWith("/images/") ||
    url.pathname === "/theme-init.js" ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/apple-touch-icon.png"
  ) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

/**
 * Push notifications.
 *
 * FCM `data`-only messages arrive here as an ordinary Push API event, so this
 * renders them itself rather than importing the Firebase SDK into the worker.
 * That keeps the whole feature CDN-free (the app's CSP has no CDN, and it is
 * expected to run on a LAN) and means one service worker instead of two.
 *
 * Rendering here is also what puts the app's own icon and name on every
 * notification — a browser default would otherwise show the origin.
 */
const NOTIFICATION_ICON = "/images/pwa-icon-192.png";
const APP_NAME = "WA Scheduler";

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    const parsed = event.data.json();
    // FCM nests its own; a bare push (or a test) may not.
    payload = parsed.data ?? parsed ?? {};
  } catch {
    payload = { body: event.data.text() };
  }

  const title = payload.title || APP_NAME;
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || "",
      icon: NOTIFICATION_ICON,
      badge: NOTIFICATION_ICON,
      // Same type replaces the previous one rather than stacking: ten failed
      // sends should leave one notification saying so, not ten.
      tag: payload.type || "wa-scheduler",
      renotify: true,
      data: { link: payload.link || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = event.notification.data?.link || "/";
  const target = new URL(link, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      // Focus an open dashboard rather than opening a second one.
      for (const client of windows) {
        if (client.url.startsWith(self.location.origin)) {
          await client.focus();
          if ("navigate" in client) await client.navigate(target);
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
