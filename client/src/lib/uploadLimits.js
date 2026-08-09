/**
 * The server's upload limits, on the client.
 *
 * There is exactly one allowlist — `config.upload.allowedMimeTypes` — and this
 * fetches it rather than restating it. A second copy in the SPA would drift
 * the first time an operator edits `ALLOWED_MIME_TYPES`, and would then either
 * hide files the server accepts or offer files it refuses.
 *
 * Used by the share screen, which has to explain *before* uploading why a
 * shared file is not on offer. Everywhere else the server's 400 arrives in
 * time to say it.
 */

import { api } from "./api.js";
import { reconcileType, sniffBlob } from "./fileSignature.js";

/** Values that match the defaults in `src/lib/config.js`, for the offline case. */
const FALLBACK_LIMITS = {
  maxFileSize: 50 * 1024 * 1024,
  maxFileSizeMb: 50,
  allowedMimeTypes: [],
  maxFilesPerMessage: 10,
  maxFilesPerGalleryUpload: 20,
};

let cached = null;
let inFlight = null;

/**
 * @param {AbortSignal} [signal]
 * @returns {Promise<typeof FALLBACK_LIMITS>}
 */
export async function fetchUploadLimits(signal) {
  if (cached) return cached;
  if (!inFlight) {
    inFlight = (async () => {
      try {
        const response = await api("/upload-limits", { signal });
        const result = await response.json();
        if (!result.success) throw new Error(result.error);
        cached = { ...FALLBACK_LIMITS, ...result.data };
        return cached;
      } finally {
        inFlight = null;
      }
    })();
  }
  return inFlight;
}

/** Test seam and logout hook — the limits are per-install, not per-session. */
export function resetUploadLimits() {
  cached = null;
  inFlight = null;
}

/**
 * An empty allowlist means "the server did not tell us", not "nothing is
 * allowed" — refusing everything because a GET failed would be worse than
 * letting the upload try and report the real answer.
 *
 * @param {string[]} allowed
 * @param {string} type
 */
function isTypeAllowed(allowed, type) {
  if (!allowed || allowed.length === 0) return true;
  return allowed.includes(type);
}

/**
 * Decide whether one file can be uploaded, using the bytes rather than the
 * label.
 *
 * @param {File | Blob} file
 * @param {typeof FALLBACK_LIMITS} limits
 * @returns {Promise<{
 *   ok: boolean,
 *   type: string,
 *   declaredType: string,
 *   mismatch: boolean,
 *   reason: "size" | "type" | "empty" | null,
 * }>}
 */
export async function checkUpload(file, limits) {
  const declaredType = (file?.type || "").toLowerCase().split(";")[0].trim();
  const sniffed = await sniffBlob(file);
  const { type, mismatch } = reconcileType(declaredType, sniffed);

  if (!file || file.size === 0) {
    return { ok: false, type, declaredType, mismatch, reason: "empty" };
  }
  if (file.size > (limits?.maxFileSize ?? FALLBACK_LIMITS.maxFileSize)) {
    return { ok: false, type, declaredType, mismatch, reason: "size" };
  }
  if (!isTypeAllowed(limits?.allowedMimeTypes, type)) {
    return { ok: false, type, declaredType, mismatch, reason: "type" };
  }
  return { ok: true, type, declaredType, mismatch, reason: null };
}

export default { fetchUploadLimits, resetUploadLimits, checkUpload };
