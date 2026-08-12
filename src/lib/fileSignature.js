/**
 * What an uploaded file actually is, as opposed to what the request said.
 *
 * `fileFilter` can only test `file.mimetype`, and that value is a *header the
 * client wrote* — `curl -F "media=@shell.html;type=image/png"` passes it, and
 * so does any browser extension or script. So the allowlist alone answered a
 * question nobody was asking, and the file that reached `uploads/` and then
 * the gallery could be anything at all.
 *
 * This is the second half: after multer has written the file, its leading
 * bytes are read and the declaration is checked against them.
 *
 * The reconciliation rules mirror
 * [client/src/lib/fileSignature.js](../../client/src/lib/fileSignature.js) —
 * the share-target path already had to answer the same question before
 * uploading — with the server staying authoritative. Two of them are less
 * obvious than they look:
 *
 *  - **A container signature is not a contradiction.** `.docx`, `.xlsx`,
 *    `.pptx` and every OpenDocument format are ZIP archives, and `.doc`,
 *    `.xls` and `.ppt` are all the same compound-document header. The bytes
 *    genuinely cannot tell them apart, so the declaration stands.
 *  - **No signature is not the same as a wrong one.** Plain text, CSV, JSON
 *    and XML have no magic bytes at all. They are accepted on the declaration,
 *    but *only* if the declaration is one of those formats: a file announced
 *    as `image/png` whose bytes are not a PNG is refused, because for that
 *    type there was evidence to be had and it was absent.
 */

import { fileTypeFromFile } from "file-type";

/** Formats with no magic bytes, accepted on their declaration alone. */
const SIGNATURELESS = new Set([
  "text/plain",
  "text/csv",
  "text/markdown",
  "text/xml",
  "application/xml",
  "application/json",
]);

/** ZIP-based formats: every one of them sniffs as a ZIP archive. */
const ZIP_BASED = new Set([
  "application/zip",
  "application/x-zip-compressed",
  "application/epub+zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.presentation",
]);

/** Compound-document formats, likewise indistinguishable from each other. */
const OLE_BASED = new Set([
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
]);

/** What a container signature is allowed to stand for. */
const CONTAINERS = new Map([
  ["application/zip", ZIP_BASED],
  ["application/x-zip-compressed", ZIP_BASED],
  // What `file-type` calls the OLE compound file binary format.
  ["application/x-cfb", OLE_BASED],
  ["application/msword", OLE_BASED],
]);

/**
 * Spellings of one format that different platforms disagree about. Being in
 * the same group means neither contradicts the other.
 */
const EQUIVALENT = [
  new Set(["image/jpeg", "image/jpg"]),
  new Set(["audio/mpeg", "audio/mp3", "audio/mpeg3", "audio/x-mpeg-3"]),
  new Set(["audio/mp4", "audio/m4a", "audio/x-m4a"]),
  new Set(["audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave"]),
  new Set(["audio/ogg", "application/ogg", "video/ogg"]),
  new Set(["video/quicktime", "video/mov", "video/x-quicktime"]),
  new Set(["application/vnd.rar", "application/x-rar-compressed"]),
  new Set(["application/gzip", "application/x-gzip"]),
  new Set(["application/x-tar", "application/tar"]),
];

/** @param {unknown} value @returns {string} */
export function normalizeMime(value) {
  return String(value ?? "")
    .toLowerCase()
    .split(";")[0]
    .trim();
}

/**
 * @param {string} a
 * @param {string} b
 * @returns {boolean} whether these name the same format
 */
function sameFormat(a, b) {
  if (a === b) return true;
  return EQUIVALENT.some((group) => group.has(a) && group.has(b));
}

/**
 * Reconcile a declared type with a sniffed one.
 *
 * @param {string} declared the client's `Content-Type` for this part
 * @param {string|null} sniffed what the bytes say, or null when unrecognized
 * @returns {{type: string, mismatch: boolean, unverifiable: boolean}}
 */
export function reconcileType(declared, sniffed) {
  const claimed = normalizeMime(declared);
  const found = normalizeMime(sniffed) || null;

  if (!found) {
    return {
      type: claimed,
      mismatch: false,
      unverifiable: !SIGNATURELESS.has(claimed),
    };
  }
  if (!claimed || sameFormat(claimed, found)) {
    return { type: found, mismatch: false, unverifiable: false };
  }
  // The signature names a container the declared type lives inside.
  if (CONTAINERS.get(found)?.has(claimed)) {
    return { type: claimed, mismatch: false, unverifiable: false };
  }
  return { type: found, mismatch: true, unverifiable: false };
}

/**
 * Read a file's leading bytes and decide whether it may be kept.
 *
 * @param {{path: string, mimetype?: string, originalname?: string}} file
 * @param {string[]} allowed the mime allowlist this mount enforces
 * @returns {Promise<{ok: boolean, type: string, reason?: string}>}
 */
export async function verifyFileContent(file, allowed) {
  let sniffed = null;
  try {
    const detected = await fileTypeFromFile(file.path);
    sniffed = detected?.mime ?? null;
  } catch {
    // Unreadable at this point means the upload is already broken; treat it
    // as unverified rather than as a verdict about the content.
    sniffed = null;
  }

  const name = file.originalname || "file";
  const { type, mismatch, unverifiable } = reconcileType(
    file.mimetype,
    sniffed,
  );

  if (mismatch) {
    return {
      ok: false,
      type,
      reason: `${name} is a ${type} file, not the ${normalizeMime(file.mimetype)} it was sent as`,
    };
  }
  if (unverifiable) {
    return {
      ok: false,
      type,
      reason: `${name} does not contain the ${normalizeMime(file.mimetype)} data it was sent as`,
    };
  }
  if (!allowed.includes(type)) {
    return { ok: false, type, reason: `Unsupported file type: ${type}` };
  }
  return { ok: true, type };
}

export default { verifyFileContent, reconcileType, normalizeMime };
