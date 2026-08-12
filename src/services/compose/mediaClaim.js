/**
 * Who owns the files a compose request uploaded.
 *
 * A compose request can create files three ways — multer writes uploads, the
 * gallery materializes copies, "save to gallery" keeps originals — and can
 * then fail at any of a dozen validation points. Every one of those exits has
 * to delete exactly the files that no queued job will ever reference, and no
 * others: deleting too much removes media a queued job still needs, deleting
 * too little fills `uploads/` with files nothing points at.
 *
 * In `handleCompose` that was `cleanupUnclaimedUploads()` called by hand at
 * twenty-odd return statements, with a `claimedPaths` set updated at six
 * others. Missing one is invisible until a disk fills or a scheduled send
 * finds its file gone.
 *
 * So it is one object with one rule: **a file is deleted unless something
 * claimed it.** Claim when a job that will send it has been created; release
 * on every other exit.
 */

import { cleanupFiles } from "../../lib/fileCleanup.js";

/**
 * @typedef {object} MediaClaim
 * @property {string[]} paths every file this request produced, in send order
 * @property {(paths?: string[]) => void} claim mark files as belonging to a
 *   queued job — called with no arguments, claims everything
 * @property {() => void} release delete whatever was never claimed
 * @property {(paths: string[]) => string[]} galleryIdsFor which gallery
 *   originals these copies came from
 */

/**
 * @param {object[]} [files] `req.files` from multer
 * @returns {MediaClaim}
 */
export function createMediaClaim(files = []) {
  const paths = files.map((file) => file.path).filter(Boolean);
  const claimed = new Set();
  /** Copy path → the gallery item it was copied from. */
  const galleryItemByPath = new Map();

  return {
    paths,

    /**
     * Record a gallery copy, so a delivered job can still point at the
     * original after the copy is deleted.
     *
     * @param {string} path
     * @param {string} galleryItemId
     */
    addGalleryCopy(path, galleryItemId) {
      galleryItemByPath.set(path, galleryItemId);
      paths.push(path);
    },

    galleryItemByPath,

    claim(which = paths) {
      for (const path of which) claimed.add(path);
    },

    release() {
      cleanupFiles(paths.filter((path) => !claimed.has(path)));
    },

    galleryIdsFor(which) {
      return which.map((path) => galleryItemByPath.get(path)).filter(Boolean);
    },
  };
}

export default { createMediaClaim };
