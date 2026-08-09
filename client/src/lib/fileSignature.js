/**
 * What a file actually is, as opposed to what it says it is.
 *
 * A shared file arrives with a name and a `type` chosen by whichever app did
 * the sharing. Neither is evidence: an Android gallery app will happily label
 * a `.jpg` as `image/*`, a file manager sends `application/octet-stream` for
 * everything, and a hostile share can claim `image/png` for a payload that is
 * nothing of the sort. So before a shared file is offered as an attachment its
 * leading bytes are read and compared with what it claimed.
 *
 * This is deliberately *not* a general-purpose type library. It knows the
 * container formats the upload allowlist contains, and it says "unknown"
 * rather than guessing — an unknown signature is not a rejection, because
 * plain text, CSV and JSON have no signature at all and are perfectly valid
 * uploads.
 *
 * The server still validates; this is the half that can explain the problem
 * before anything is uploaded.
 */

/** Enough for every signature below, including the MP4 brand at offset 8. */
const SNIFF_BYTES = 32;

const textDecoder = new TextDecoder("latin1");

/** @param {Uint8Array} bytes @param {number} start @param {number} end */
function ascii(bytes, start, end) {
  return textDecoder.decode(bytes.subarray(start, end));
}

/** @param {Uint8Array} bytes @param {number[]} pattern @param {number} at */
function startsWith(bytes, pattern, at = 0) {
  if (bytes.length < at + pattern.length) return false;
  return pattern.every((byte, index) => bytes[at + index] === byte);
}

/**
 * ISO base media (`ftyp`) covers MP4, MOV, M4A and 3GP — one container, four
 * mime types, told apart only by the brand that follows.
 *
 * @param {Uint8Array} bytes
 * @returns {string | null}
 */
function isoBaseMediaType(bytes) {
  if (ascii(bytes, 4, 8) !== "ftyp") return null;
  const brand = ascii(bytes, 8, 12);
  if (brand.startsWith("qt")) return "video/quicktime";
  if (brand.startsWith("M4A")) return "audio/mp4";
  if (brand.startsWith("3g")) return "video/3gpp";
  return "video/mp4";
}

/** @param {Uint8Array} bytes @returns {string | null} */
function riffType(bytes) {
  if (ascii(bytes, 0, 4) !== "RIFF") return null;
  const form = ascii(bytes, 8, 12);
  if (form === "WEBP") return "image/webp";
  if (form === "WAVE") return "audio/wav";
  if (form === "AVI ") return "video/x-msvideo";
  return null;
}

/**
 * An MPEG audio frame header: eleven set bits, then a version and layer that
 * are both defined. Checked properly rather than by `0xff 0xfb` alone, which
 * matches far too much binary data to be worth testing for.
 *
 * @param {Uint8Array} bytes
 */
function isMpegAudioFrame(bytes) {
  if (bytes.length < 2) return false;
  if (bytes[0] !== 0xff) return false;
  if ((bytes[1] & 0xe0) !== 0xe0) return false;
  const version = (bytes[1] >> 3) & 0b11;
  const layer = (bytes[1] >> 1) & 0b11;
  return version !== 0b01 && layer !== 0b00;
}

/**
 * Identify a byte prefix.
 *
 * @param {Uint8Array} bytes the first bytes of a file
 * @returns {string | null} a mime type, or `null` when nothing matched
 */
export function sniffBytes(bytes) {
  if (!bytes || bytes.length < 4) return null;

  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return "image/png";
  if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")
    return "image/gif";
  if (startsWith(bytes, [0x42, 0x4d])) return "image/bmp";
  // Both the JPEG-XL codestream and its ISO-BMFF wrapper.
  if (startsWith(bytes, [0xff, 0x0a])) return "image/jxl";

  const riff = riffType(bytes);
  if (riff) return riff;

  const iso = isoBaseMediaType(bytes);
  if (iso) {
    // HEIC/AVIF are ISO-BMFF too, and are images rather than video.
    const brand = ascii(bytes, 8, 12);
    if (brand.startsWith("heic") || brand.startsWith("heix"))
      return "image/heic";
    if (brand.startsWith("avif")) return "image/avif";
    return iso;
  }

  // EBML: Matroska and WebM share it; WebM is what a browser will play.
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return "video/webm";
  if (ascii(bytes, 0, 4) === "OggS") return "audio/ogg";
  if (ascii(bytes, 0, 4) === "fLaC") return "audio/flac";
  if (ascii(bytes, 0, 3) === "ID3" || isMpegAudioFrame(bytes))
    return "audio/mpeg";

  if (ascii(bytes, 0, 5) === "%PDF-") return "application/pdf";
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return "application/zip";
  if (startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) return "application/zip";
  if (ascii(bytes, 0, 4) === "Rar!") return "application/vnd.rar";
  if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]))
    return "application/x-7z-compressed";
  if (startsWith(bytes, [0x1f, 0x8b])) return "application/gzip";
  // The legacy Office/`.doc` compound-document header.
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))
    return "application/msword";
  if (ascii(bytes, 0, 5) === "{\\rtf") return "application/rtf";

  return null;
}

/** ZIP-based formats: the signature is `application/zip` for all of them. */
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

/**
 * Reconcile the declared type with the sniffed one.
 *
 * The rule is "evidence wins, but only where there is evidence":
 *
 * - nothing sniffed → keep what was declared (text, CSV, JSON have no magic)
 * - the two agree → keep it
 * - the signature is a *container* shared by several declared types (ZIP for
 *   `.docx`, OLE for `.doc`) → keep the declared type, since the bytes cannot
 *   tell them apart and the declaration is not contradicted
 * - otherwise → the sniffed type wins, and `mismatch` says so
 *
 * The caller then checks the resolved type against the allowlist, so a `.exe`
 * announced as `image/png` is refused for what it is.
 *
 * @param {string} declared the `File.type` the OS supplied (may be empty)
 * @param {string | null} sniffed the result of {@link sniffBytes}
 * @returns {{ type: string, mismatch: boolean }}
 */
export function reconcileType(declared, sniffed) {
  const claimed = (declared || "").toLowerCase().split(";")[0].trim();
  if (!sniffed) return { type: claimed, mismatch: false };
  if (!claimed) return { type: sniffed, mismatch: false };
  if (claimed === sniffed) return { type: sniffed, mismatch: false };

  if (sniffed === "application/zip" && ZIP_BASED.has(claimed))
    return { type: claimed, mismatch: false };
  if (sniffed === "application/msword" && OLE_BASED.has(claimed))
    return { type: claimed, mismatch: false };
  // Aliases the platforms disagree about but which name the same bytes.
  if (
    sniffed === "audio/mpeg" &&
    (claimed === "audio/mp3" || claimed === "mp3")
  )
    return { type: "audio/mpeg", mismatch: false };
  if (sniffed === "audio/mp4" && claimed === "audio/m4a")
    return { type: "audio/mp4", mismatch: false };

  return { type: sniffed, mismatch: true };
}

/**
 * Read a blob's leading bytes and say what it really is.
 *
 * @param {Blob} blob
 * @returns {Promise<string | null>}
 */
export async function sniffBlob(blob) {
  if (!blob || blob.size === 0) return null;
  try {
    const head = await blob.slice(0, SNIFF_BYTES).arrayBuffer();
    return sniffBytes(new Uint8Array(head));
  } catch {
    // An unreadable blob is the caller's problem, not a type verdict.
    return null;
  }
}

export default { sniffBytes, sniffBlob, reconcileType };
