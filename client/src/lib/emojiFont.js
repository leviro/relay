/**
 * Drawing emoji in one chosen set, everywhere — including the textarea.
 *
 * A codepoint carries no appearance. The browser draws it with whatever emoji
 * font the machine has, so the same message looks like Noto on Linux, Segoe on
 * Windows and Apple's set on a Mac, and shows empty boxes on a machine with no
 * emoji font at all.
 *
 * **This is a font, not a sprite sheet, and that is the whole point.** The
 * message is typed into a `<textarea>`, which renders text and nothing else —
 * no images, no per-character styling — so nothing image-based can reach it.
 * A font can: registering it and listing it *after* the interface font in the
 * family stack makes the browser fall back per character, so Latin and Arabic
 * still come from the UI font while emoji come from the chosen set. Picker,
 * editor and preview are then consistent without any of them special-casing
 * emoji.
 *
 * Downloaded only when a set is chosen, then kept in IndexedDB as a blob, so
 * it costs one download rather than one per visit — and so it keeps working
 * offline, which the HTTP cache does not promise.
 */

const DB_NAME = "wa-emoji";
const DB_VERSION = 1;
const STORE = "packs";
const FONT_KEY = "font";
const FONTS_BASE = "/emoji/fonts";

/**
 * The family name the CSS stack refers to. Registering under a fixed name
 * means the stylesheet never has to change when the set does.
 */
export const EMOJI_FAMILY = "WAEmoji";

/** Fires when the set changes, so open pickers and Settings re-read it. */
export const EMOJI_FONT_EVENT = "wa:emoji-font";

/** No download, no registration — whatever the machine already has. */
export const SYSTEM_FONT = "system";

/**
 * @returns {Promise<IDBDatabase|null>} null where IndexedDB is unavailable
 *   (private windows, hardened browsers) — the system font still works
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

/** The FontFace currently registered, so it can be removed again. */
let registered = null;
let registeredUrl = null;

/**
 * @param {Blob} blob
 * @param {string} format
 * @returns {Promise<boolean>}
 */
async function register(blob, format) {
  if (typeof FontFace === "undefined" || !document.fonts) return false;
  unregister();
  try {
    registeredUrl = URL.createObjectURL(blob);
    const face = new FontFace(
      EMOJI_FAMILY,
      `url(${registeredUrl}) format("${format}")`,
    );
    await face.load();
    document.fonts.add(face);
    registered = face;
    return true;
  } catch {
    // A font the browser rejects (an unsupported COLR version, a truncated
    // download) must leave the interface on the system font rather than on a
    // family that resolves to nothing.
    unregister();
    return false;
  }
}

function unregister() {
  if (registered && document.fonts) {
    document.fonts.delete(registered);
    registered = null;
  }
  if (registeredUrl) {
    URL.revokeObjectURL(registeredUrl);
    registeredUrl = null;
  }
}

/**
 * Register whatever was installed, if anything.
 *
 * Called once at start-up. Reads IndexedDB, not the network — an installed set
 * must not cost a request on every visit.
 *
 * @returns {Promise<string|null>} the active set's key
 */
export async function applyInstalledFont() {
  const db = await openDb();
  if (!db) return null;
  const stored = await withStore(db, "readonly", (store) =>
    store.get(FONT_KEY),
  );
  db.close();
  if (!stored?.blob) return null;

  const ok = await register(stored.blob, stored.format || "truetype");
  return ok ? stored.style : null;
}

/**
 * @returns {Promise<string|null>} the installed set's key, without registering
 */
export async function installedFontKey() {
  const db = await openDb();
  if (!db) return null;
  const stored = await withStore(db, "readonly", (store) =>
    store.get(FONT_KEY),
  );
  db.close();
  return stored?.style ?? null;
}

/**
 * The sets this installation actually ships, with their licences.
 *
 * Read from a manifest rather than hard-coded, so a deployment that fetched
 * only one does not offer three that would 404 — and so the attribution
 * travels with the files instead of being duplicated in the UI.
 *
 * @returns {Promise<{key: string, name: string, bytes: number, licence: string, credit: string, url: string}[]>}
 */
export async function availableFonts() {
  try {
    const response = await fetch(`${FONTS_BASE}/index.json`, {
      credentials: "same-origin",
    });
    if (!response.ok) return [];
    const fonts = await response.json();
    return Array.isArray(fonts) ? fonts : [];
  } catch {
    return [];
  }
}

/**
 * Download a set, keep it, and start using it.
 *
 * @param {{key: string, file: string, format: string}} font
 * @param {(loaded: number, total: number) => void} [onProgress]
 * @returns {Promise<{bytes: number}>}
 */
export async function installFont(font, onProgress) {
  const response = await fetch(`${FONTS_BASE}/${font.file}`, {
    credentials: "same-origin",
  });
  if (!response.ok) {
    throw new Error(`Emoji set unavailable (${response.status})`);
  }

  const total = Number(response.headers.get("content-length")) || 0;
  let blob;
  if (response.body && onProgress) {
    // Several megabytes deserves a progress bar on a slow connection.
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
    blob = new Blob(chunks);
  } else {
    blob = await response.blob();
  }

  const ok = await register(blob, font.format);
  if (!ok) throw new Error("This browser could not load that emoji font");

  const db = await openDb();
  if (db) {
    await withStore(db, "readwrite", (store) =>
      store.put({ style: font.key, format: font.format, blob }, FONT_KEY),
    );
    db.close();
  }
  announce();
  return { bytes: blob.size };
}

/**
 * @returns {Promise<void>}
 */
export async function removeFont() {
  unregister();
  const db = await openDb();
  if (db) {
    await withStore(db, "readwrite", (store) => store.delete(FONT_KEY));
    db.close();
  }
  announce();
}

function announce() {
  window.dispatchEvent(new Event(EMOJI_FONT_EVENT));
}

export default {
  EMOJI_FAMILY,
  EMOJI_FONT_EVENT,
  SYSTEM_FONT,
  applyInstalledFont,
  installedFontKey,
  availableFonts,
  installFont,
  removeFont,
};
