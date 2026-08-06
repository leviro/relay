/**
 * The optional full emoji pack.
 *
 * The built-in set (`emojiData.js`) is a few hundred emoji compiled into the
 * bundle, and it is what everyone gets by default. The full pack is ~1,870
 * emoji with emoji-mart's keywords, and it is deliberately **not** part of the
 * bundle: it lives at `/emoji/full.json` and nothing imports it, so the
 * browser never requests it merely by loading the dashboard. It is fetched
 * once, when the operator asks for it in Settings, and then read from
 * IndexedDB — not from the network — on every subsequent visit.
 *
 * IndexedDB rather than `localStorage`, which is synchronous and would block
 * the main thread on every read of a payload this size, and rather than the
 * HTTP cache, which the browser may evict without telling anyone. Here the
 * install is a decision the operator made and can undo.
 *
 * Both datasets share one shape — groups of `"<char> <keywords>"` strings — so
 * the picker swaps an array rather than branching on which one is loaded.
 */

const DB_NAME = "wa-emoji";
const DB_VERSION = 1;
const STORE = "packs";
const PACK_KEY = "full";
const PACK_URL = "/emoji/full.json";

/** Fires when the pack is installed or removed, so open pickers re-read it. */
export const EMOJI_PACK_EVENT = "wa:emoji-pack";

/**
 * @returns {Promise<IDBDatabase|null>} null wherever IndexedDB is unavailable
 *   (private windows, hardened browsers) — the built-in set still works
 */
function openDb() {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

/**
 * @param {IDBDatabase} db
 * @param {IDBTransactionMode} mode
 * @param {(store: IDBObjectStore) => IDBRequest} run
 * @returns {Promise<any>}
 */
function withStore(db, mode, run) {
  return new Promise((resolve) => {
    try {
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * The installed pack, or null.
 *
 * @returns {Promise<object[]|null>}
 */
export async function readInstalledPack() {
  const db = await openDb();
  if (!db) return null;
  const stored = await withStore(db, "readonly", (store) =>
    store.get(PACK_KEY),
  );
  db.close();
  return Array.isArray(stored?.groups) ? stored.groups : null;
}

/**
 * @returns {Promise<boolean>}
 */
export async function isPackInstalled() {
  return (await readInstalledPack()) !== null;
}

/**
 * Download the pack and keep it.
 *
 * @param {(loaded: number, total: number) => void} [onProgress]
 * @returns {Promise<{groups: object[], bytes: number}>}
 */
export async function installPack(onProgress) {
  const response = await fetch(PACK_URL, { credentials: "same-origin" });
  if (!response.ok) {
    throw new Error(`Emoji pack unavailable (${response.status})`);
  }

  const total = Number(response.headers.get("content-length")) || 0;
  let body;
  if (response.body && onProgress) {
    // Streamed so the button can show progress; a 90 KB download is quick on a
    // LAN and slow enough to need feedback on a bad connection.
    const reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      onProgress(loaded, total);
    }
    const merged = new Uint8Array(loaded);
    let at = 0;
    for (const chunk of chunks) {
      merged.set(chunk, at);
      at += chunk.byteLength;
    }
    // Decoded in one pass rather than per chunk: a multi-byte character can
    // straddle a chunk boundary, and decoding each piece alone would split it.
    body = new TextDecoder().decode(merged);
  } else {
    body = await response.text();
  }

  const groups = JSON.parse(body);
  if (!Array.isArray(groups) || groups.length === 0) {
    throw new Error("Emoji pack is empty");
  }

  const db = await openDb();
  if (db) {
    await withStore(db, "readwrite", (store) =>
      store.put({ groups, installedAt: Date.now() }, PACK_KEY),
    );
    db.close();
  }
  announce();
  return { groups, bytes: body.length };
}

/**
 * @returns {Promise<void>}
 */
export async function removePack() {
  const db = await openDb();
  if (db) {
    await withStore(db, "readwrite", (store) => store.delete(PACK_KEY));
    db.close();
  }
  announce();
}

function announce() {
  window.dispatchEvent(new Event(EMOJI_PACK_EVENT));
}

export default {
  readInstalledPack,
  isPackInstalled,
  installPack,
  removePack,
  EMOJI_PACK_EVENT,
};
