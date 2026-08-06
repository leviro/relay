/**
 * Drawing emoji in one chosen style, instead of whichever font the machine has.
 *
 * A codepoint carries no appearance. On Linux the browser reaches for Noto, on
 * Windows for Segoe, on a Mac for Apple's set — so the same picker looks
 * different on every machine, and on a minimal server image with no emoji font
 * installed it shows empty boxes. Picking a style means shipping the pictures,
 * which is what `scripts/build-emoji-sheets.js` packs.
 *
 * Downloaded only when a style is chosen, then kept in IndexedDB — the sheet
 * is ~3.7 MB, and paying that on every visit (or on a visit that never opens
 * the editor) is exactly what the setting exists to avoid.
 *
 * **This cannot reach the textarea.** A `<textarea>` renders text and nothing
 * else — no images, no per-character styling — so the box being typed into
 * always uses the system font. The picker and the message preview are rendered
 * elements and can be styled; that limit is the browser's, not a shortcut.
 */

const DB_NAME = "wa-emoji";
const DB_VERSION = 1;
const STORE = "packs";
const SHEET_KEY = "sheet";
const SHEETS_BASE = "/emoji/sheets";

/** Fires when the style changes, so open pickers re-read it. */
export const EMOJI_STYLE_EVENT = "wa:emoji-style";

/** The system font. Always available, never downloaded. */
export const SYSTEM_STYLE = "system";

/**
 * A character's key in a sheet map.
 *
 * `U+FE0F` — the "render as emoji" hint — is dropped, because the datasets
 * disagree about whether it belongs in the sequence and the build script drops
 * it too. The two must stay in step; a mismatch shows as an emoji that
 * silently falls back to the system font.
 *
 * @param {string} char
 * @returns {string}
 */
export function unifiedKey(char) {
  return [...char]
    .map((point) => point.codePointAt(0).toString(16).toUpperCase())
    .filter((point) => point !== "FE0F")
    .join("-");
}

/**
 * Inline styles that show one cell of the sheet.
 *
 * The percentages are how a CSS sprite works on a grid whose cell size is a
 * fraction of the whole: scaling the background to `cols × 100%` makes one
 * cell exactly the element's size, and the position interpolates across the
 * `cols - 1` steps between the first and last cell.
 *
 * @param {{cols: number, rows: number, url: string, map: object}} sheet
 * @param {string} char
 * @returns {object|null} null when the sheet has no art for this character
 */
export function spriteStyle(sheet, char) {
  const cell = sheet?.map?.[unifiedKey(char)];
  if (!cell) return null;
  const [x, y] = cell;
  return {
    backgroundImage: `url(${sheet.url})`,
    backgroundSize: `${sheet.cols * 100}% ${sheet.rows * 100}%`,
    backgroundPosition: `${(x / (sheet.cols - 1)) * 100}% ${(y / (sheet.rows - 1)) * 100}%`,
    backgroundRepeat: "no-repeat",
  };
}

/**
 * @returns {Promise<IDBDatabase|null>}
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

/** Object URLs are per-document; the blob in IndexedDB is what persists. */
let activeObjectUrl = null;

/**
 * The installed sheet, ready to draw with.
 *
 * @returns {Promise<{style: string, cols: number, rows: number, map: object, url: string}|null>}
 */
export async function readInstalledSheet() {
  const db = await openDb();
  if (!db) return null;
  const stored = await withStore(db, "readonly", (store) =>
    store.get(SHEET_KEY),
  );
  db.close();
  if (!stored?.blob || !stored?.map) return null;

  if (activeObjectUrl) URL.revokeObjectURL(activeObjectUrl);
  activeObjectUrl = URL.createObjectURL(stored.blob);
  return { ...stored, url: activeObjectUrl };
}

/**
 * Which styles this installation actually packed.
 *
 * Read from the manifest rather than hard-coded, so a deployment that only
 * built one style does not offer three that would 404.
 *
 * @returns {Promise<string[]>}
 */
export async function availableStyles() {
  try {
    const response = await fetch(`${SHEETS_BASE}/index.json`, {
      credentials: "same-origin",
    });
    if (!response.ok) return [];
    const styles = await response.json();
    return Array.isArray(styles) ? styles : [];
  } catch {
    // No manifest is the normal state for an installation that never packed
    // artwork — the system font still works.
    return [];
  }
}

/**
 * Download a style and keep it.
 *
 * @param {string} style
 * @param {(loaded: number, total: number) => void} [onProgress]
 * @returns {Promise<{bytes: number}>}
 */
export async function installSheet(style, onProgress) {
  const mapResponse = await fetch(`${SHEETS_BASE}/${style}.json`, {
    credentials: "same-origin",
  });
  if (!mapResponse.ok) {
    throw new Error(`Emoji style unavailable (${mapResponse.status})`);
  }
  const { cols, rows, map } = await mapResponse.json();

  const imageResponse = await fetch(`${SHEETS_BASE}/${style}.png`, {
    credentials: "same-origin",
  });
  if (!imageResponse.ok) {
    throw new Error(`Emoji artwork unavailable (${imageResponse.status})`);
  }

  const total = Number(imageResponse.headers.get("content-length")) || 0;
  let blob;
  if (imageResponse.body && onProgress) {
    // Several megabytes is long enough to need a progress bar on a slow link.
    const reader = imageResponse.body.getReader();
    const chunks = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      onProgress(loaded, total);
    }
    blob = new Blob(chunks, { type: "image/png" });
  } else {
    blob = await imageResponse.blob();
  }

  const db = await openDb();
  if (db) {
    await withStore(db, "readwrite", (store) =>
      store.put({ style, cols, rows, map, blob }, SHEET_KEY),
    );
    db.close();
  }
  announce();
  return { bytes: blob.size };
}

/**
 * @returns {Promise<void>}
 */
export async function removeSheet() {
  const db = await openDb();
  if (db) {
    await withStore(db, "readwrite", (store) => store.delete(SHEET_KEY));
    db.close();
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  announce();
}

function announce() {
  window.dispatchEvent(new Event(EMOJI_STYLE_EVENT));
}

export default {
  unifiedKey,
  spriteStyle,
  readInstalledSheet,
  availableStyles,
  installSheet,
  removeSheet,
  EMOJI_STYLE_EVENT,
  SYSTEM_STYLE,
};
