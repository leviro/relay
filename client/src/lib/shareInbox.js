/**
 * The page's half of the Web Share Target.
 *
 * The service worker catches the OS's POST to `/share-target`, parks the
 * payload in a Cache Storage bucket of its own and redirects here with nothing
 * but an id. This module reads that bucket back.
 *
 * Why Cache Storage and not the URL: a shared video is tens of megabytes, and
 * a query string or a `data:` URL big enough to carry it either exceeds what
 * the browser will navigate to or lands the whole file in history, in the
 * referrer and in every log along the way. The id is eight characters; the
 * bytes never leave the origin's storage until the operator picks a
 * destination.
 *
 * The names below are a contract with `public/sw.js` — change one and change
 * the other. `tests/shareTarget.test.js` pins them together.
 */

const CACHE_PREFIX = "wa-scheduler";
export const SHARE_CACHE_PREFIX = `${CACHE_PREFIX}-share-`;
export const SHARE_META_URL = "/__share/meta";
export const SHARE_FILE_URL = "/__share/file/";
/** Matches `SHARE_TTL_MS` in the worker. */
export const SHARE_TTL_MS = 60 * 60 * 1000;
/** Matches `SHARE_MAX_FILES` in the worker — what one share may park. */
export const SHARE_MAX_FILES = 20;

/** Where the app remembers a share it had to interrupt for a login. */
const PENDING_KEY = "wa:pending-share";

export function shareCacheName(id) {
  return `${SHARE_CACHE_PREFIX}${id}`;
}

/** Cache Storage is absent over plain HTTP on a non-localhost origin. */
export function isShareStorageAvailable() {
  return typeof caches !== "undefined";
}

/**
 * Read a parked share.
 *
 * Returns `null` for an id that was never stored, was already consumed, or has
 * aged past the TTL — all of which the share screen reports the same way,
 * because from the operator's side they are the same event.
 *
 * @param {string} id
 * @returns {Promise<null | {
 *   id: string, createdAt: number, title: string, text: string, url: string,
 *   files: File[],
 * }>}
 */
export async function readShare(id) {
  if (!id || !isShareStorageAvailable()) return null;
  const name = shareCacheName(id);
  if (!(await caches.has(name))) return null;

  const cache = await caches.open(name);
  const metaResponse = await cache.match(SHARE_META_URL);
  if (!metaResponse) return null;

  let meta;
  try {
    meta = await metaResponse.json();
  } catch {
    // A meta record we cannot parse is not recoverable; drop the bucket so it
    // does not sit there until the TTL.
    await caches.delete(name);
    return null;
  }

  if (Date.now() - (meta.createdAt ?? 0) > SHARE_TTL_MS) {
    await caches.delete(name);
    return null;
  }

  const described = Array.isArray(meta.files) ? meta.files : [];
  const files = [];
  for (const [index, entry] of described.entries()) {
    const response = await cache.match(`${SHARE_FILE_URL}${index}`);
    if (!response) continue;
    const blob = await response.blob();
    // Rebuilt as a File so it can go straight into a FormData or Compose's
    // attachment list, indistinguishable from one the operator picked.
    files.push(
      new File([blob], entry.name || `shared-${index}`, {
        type: entry.type || blob.type || "application/octet-stream",
        lastModified: meta.createdAt ?? Date.now(),
      }),
    );
  }

  return {
    id,
    createdAt: meta.createdAt ?? Date.now(),
    title: typeof meta.title === "string" ? meta.title : "",
    text: typeof meta.text === "string" ? meta.text : "",
    url: typeof meta.url === "string" ? meta.url : "",
    files,
    // Files the worker refused to park at all (see `SHARE_MAX_FILES`). Carried
    // through so the screen can say so rather than quietly showing fewer.
    droppedFiles: Number(meta.droppedFiles) || 0,
  };
}

/**
 * Delete a share once it has been handed to a destination.
 *
 * Called after Compose has the files in state or the Gallery upload has
 * returned — not before, so a failed upload can be retried from the same
 * bucket.
 *
 * @param {string} id
 */
export async function discardShare(id) {
  if (!id || !isShareStorageAvailable()) return;
  try {
    await caches.delete(shareCacheName(id));
  } catch {
    // Nothing the operator can do about it, and the sweep below will retry.
  }
  if (readPendingShare() === id) clearPendingShare();
}

/**
 * Sweep expired shares.
 *
 * The worker prunes on every incoming share, which covers the operator who
 * keeps sharing. This covers the one who shared once, never came back, and
 * whose file would otherwise sit in storage until the next share — the request
 * was explicit that a temporary shared file is not kept indefinitely.
 *
 * @returns {Promise<number>} how many buckets were dropped
 */
export async function pruneShares() {
  if (!isShareStorageAvailable()) return 0;
  let dropped = 0;
  let names;
  try {
    names = await caches.keys();
  } catch {
    return 0;
  }
  for (const name of names.filter((key) =>
    key.startsWith(SHARE_CACHE_PREFIX),
  )) {
    try {
      const cache = await caches.open(name);
      const meta = await cache.match(SHARE_META_URL);
      const body = meta ? await meta.json() : null;
      if (!body || Date.now() - (body.createdAt ?? 0) > SHARE_TTL_MS) {
        await caches.delete(name);
        dropped += 1;
      }
    } catch {
      await caches.delete(name);
      dropped += 1;
    }
  }
  return dropped;
}

/**
 * Remember the share the app was in the middle of when the session turned out
 * to be expired.
 *
 * The payload itself is already safe in Cache Storage — this is only the id,
 * so that logging in returns to the right share instead of the dashboard. It
 * is `sessionStorage`, because a share interrupted by a login belongs to that
 * tab and nothing else should inherit it.
 *
 * @param {string} id
 */
export function rememberPendingShare(id) {
  try {
    if (id) window.sessionStorage.setItem(PENDING_KEY, id);
  } catch {
    // Private mode with storage disabled: the share is lost to the redirect,
    // but nothing breaks.
  }
}

/** @returns {string} the remembered id, or `""` */
export function readPendingShare() {
  try {
    return window.sessionStorage.getItem(PENDING_KEY) || "";
  } catch {
    return "";
  }
}

export function clearPendingShare() {
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* see above */
  }
}

export default {
  readShare,
  discardShare,
  pruneShares,
  shareCacheName,
  isShareStorageAvailable,
  rememberPendingShare,
  readPendingShare,
  clearPendingShare,
};
