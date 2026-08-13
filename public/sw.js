const CACHE_PREFIX = "leviro-relay";
/**
 * Bumped with the rename, so the shell cached under the old name is replaced
 * rather than served alongside the new one — an old shell sends the old
 * `X-Requested-With` value and looks like a broken app.
 */
const CACHE_VERSION = "v5";

/**
 * The prefix these caches used before the rename.
 *
 * The sweep below filters on `CACHE_PREFIX`, so renaming it alone would leave
 * every `wa-scheduler-*` cache on disk for ever, unreferenced and never
 * collected. Listed explicitly so both generations are cleaned, and removable
 * once no browser can still be carrying one.
 */
const LEGACY_CACHE_PREFIX = "wa-scheduler";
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

/**
 * Web Share Target.
 *
 * The OS delivers a share as a POST straight at the app, which a page cannot
 * receive — so it is caught here, parked in Cache Storage under a one-time id,
 * and answered with a redirect to `/share?id=...`. The page then picks the
 * payload up by id. Files never touch the server for this step, and the URL
 * carries an id rather than the data.
 */
const SHARE_CACHE_PREFIX = `${CACHE_PREFIX}-share-`;
/**
 * A share parked by the previous build, exempted from the sweep for the same
 * reason its successor is: it is a payload the operator is in the middle of,
 * not a stale version of anything. `prunePendingShares` expires it on the
 * usual clock.
 */
const LEGACY_SHARE_CACHE_PREFIX = `${LEGACY_CACHE_PREFIX}-share-`;
const SHARE_META_URL = "/__share/meta";
const SHARE_FILE_URL = "/__share/file/";
/** Long enough to log in and choose a destination; short enough not to linger. */
const SHARE_TTL_MS = 60 * 60 * 1000;
/**
 * Caps on what one share may park.
 *
 * The manifest decides what the OS offers, but nothing stops a page on this
 * origin from posting to `/share-target` directly, and an unbounded handler
 * would happily fill the origin's storage quota with it. Neither cap is
 * silent: the count of dropped files is recorded in the meta and the share
 * screen reports it.
 */
const SHARE_MAX_FILES = 20;
const SHARE_MAX_TEXT = 8192;

/** Form fields are only trusted to be strings when they actually are. */
function sharedField(form, name) {
  const value = form.get(name);
  return typeof value === "string" ? value.slice(0, SHARE_MAX_TEXT) : "";
}

function shareCacheName(id) {
  return `${SHARE_CACHE_PREFIX}${id}`;
}

/** Drop share payloads nobody came back for. */
async function prunePendingShares() {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => name.startsWith(SHARE_CACHE_PREFIX))
      .map(async (name) => {
        try {
          const cache = await caches.open(name);
          const meta = await cache.match(SHARE_META_URL);
          const body = meta ? await meta.json() : null;
          const age = Date.now() - (body?.createdAt ?? 0);
          if (!body || age > SHARE_TTL_MS) await caches.delete(name);
        } catch {
          await caches.delete(name);
        }
      }),
  );
}

/**
 * Park one shared payload and hand back the id.
 *
 * @param {Request} request the share POST
 * @returns {Promise<string>} the id to redirect with
 */
async function stashSharedPayload(request) {
  const form = await request.formData();
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const cache = await caches.open(shareCacheName(id));

  const all = form
    .getAll("files")
    .filter((entry) => entry && entry.size >= 0 && entry.name !== undefined);
  const files = all.slice(0, SHARE_MAX_FILES);
  const described = [];

  for (const [index, file] of files.entries()) {
    // The blob is stored as an ordinary cached Response; its own headers carry
    // the name and type so the page can rebuild a File faithfully.
    await cache.put(
      `${SHARE_FILE_URL}${index}`,
      new Response(file, {
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          "Content-Length": String(file.size ?? 0),
        },
      }),
    );
    described.push({
      name: file.name || `shared-${index}`,
      type: file.type || "",
      size: file.size ?? 0,
    });
  }

  await cache.put(
    SHARE_META_URL,
    new Response(
      JSON.stringify({
        createdAt: Date.now(),
        title: sharedField(form, "title"),
        text: sharedField(form, "text"),
        url: sharedField(form, "url"),
        files: described,
        droppedFiles: all.length - files.length,
      }),
      { headers: { "Content-Type": "application/json" } },
    ),
  );

  return id;
}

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
                (name.startsWith(`${CACHE_PREFIX}-`) ||
                  name.startsWith(`${LEGACY_CACHE_PREFIX}-`)) &&
                // Share buckets are not a stale version of anything — they are
                // a payload the operator is in the middle of. They expire on
                // their own clock (`prunePendingShares`); wiping them here
                // would throw away a file the OS just handed over because an
                // update happened to land at the same moment.
                !name.startsWith(SHARE_CACHE_PREFIX) &&
                !name.startsWith(LEGACY_SHARE_CACHE_PREFIX) &&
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
  const requestUrl = new URL(request.url);

  // Must be handled before the non-GET bail-out below: this is the one POST
  // the worker owns.
  if (
    request.method === "POST" &&
    requestUrl.origin === self.location.origin &&
    requestUrl.pathname === "/share-target"
  ) {
    event.respondWith(
      (async () => {
        try {
          await prunePendingShares();
          const id = await stashSharedPayload(request);
          return Response.redirect(`/share?id=${encodeURIComponent(id)}`, 303);
        } catch (error) {
          // A payload we cannot read is not a reason to show a browser error
          // page — the share screen says so instead. Running out of storage is
          // worth telling apart from a malformed payload, because the operator
          // can actually do something about the first.
          const reason =
            error?.name === "QuotaExceededError" ? "toolarge" : "unreadable";
          return Response.redirect(`/share?error=${reason}`, 303);
        }
      })(),
    );
    return;
  }

  if (request.method !== "GET") return;

  const url = requestUrl;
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
      tag: payload.type || "leviro-relay",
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
