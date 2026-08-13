import path from "node:path";
import { config } from "./config.js";

/**
 * The parts of an edit request both platforms read the same way.
 *
 * WhatsApp and Telegram edit different collections through different queues,
 * so their services are separate on purpose — but the *request* reaching them
 * is one shape, and these three decisions have to be the same on both or the
 * API has two contracts depending on which door you came through. They were
 * written twice once already, and the copy lost the containment check below.
 */

/** A payload that was sent and could not be read. Never a valid value. */
export const MALFORMED_INTERACTIVE = Symbol("malformed-interactive");

/**
 * The builder's payload, which arrives as a JSON string under multipart.
 *
 * A malformed one is reported, not swallowed. Treating it as absent looks
 * harmless and is not: both services fall back to the payload already stored,
 * so the endpoint would answer 200 "Message updated" having thrown the
 * operator's edit away.
 *
 * @param {unknown} value
 * @returns {object|null|typeof MALFORMED_INTERACTIVE}
 */
export function parseInteractiveField(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object"
      ? parsed
      : MALFORMED_INTERACTIVE;
  } catch {
    return MALFORMED_INTERACTIVE;
  }
}

/**
 * The files multer saved for this request, as an array either way.
 *
 * `req.files` is `[]` on every multipart request handled by `.array()` and
 * absent under `.single()`, which sets `req.file`. Callers that need "did
 * files arrive" must therefore count rather than check the shape — and the
 * count is also what tells `replaceMedia` apart from a caption-only form.
 *
 * @param {object} req
 * @returns {object[]}
 */
export function uploadedFiles(req) {
  if (Array.isArray(req.files)) return req.files;
  return req.file ? [req.file] : [];
}

/**
 * Which of the paths an edit replaced may actually be deleted.
 *
 * Only the ones under `uploads/`. A gallery original is the operator's kept
 * copy and lives outside the send path's reach on purpose; the queue only ever
 * holds copies of it, so unlinking a stored path that is not a copy would
 * destroy the original. `path.relative` answering without a leading `..` is
 * the reliable test — a `startsWith` on the string accepts a sibling directory
 * whose name begins the same way.
 *
 * @param {...(string|string[]|null|undefined)} paths
 * @returns {string[]}
 */
export function replacedUploads(...paths) {
  return paths
    .flat()
    .filter(Boolean)
    .filter((stored) => {
      const relative = path.relative(
        config.uploadsDir,
        path.resolve(String(stored)),
      );
      return (
        Boolean(relative) &&
        !relative.startsWith("..") &&
        !path.isAbsolute(relative)
      );
    });
}

export default {
  MALFORMED_INTERACTIVE,
  parseInteractiveField,
  replacedUploads,
  uploadedFiles,
};
