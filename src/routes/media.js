/**
 * Cached media routes.
 *
 * Channel avatars are stored in MongoDB as base64 data URIs. Inlining them
 * into the channel list response cost ~15–20 KB per channel and made the list
 * uncacheable; serving them here instead lets the browser cache each avatar
 * independently and keeps the JSON payload small.
 *
 * These routes are mounted ahead of `internalOnly` on purpose: an `<img>` tag
 * cannot send the `X-Requested-With` header that gate requires. They are still
 * behind `requireAuth`, which reads the session cookie the browser does send.
 */

import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { requireAuth } from "../middleware/auth.js";
import { galleryFilePath, getGalleryRecord } from "../services/gallery.js";
import { getJobMediaPath } from "../services/queue.js";
import { getProfileImage } from "../services/recipientProfile.js";
import { getChannelAvatar } from "../services/waDirectory.js";

const router = Router();
const logger = createLogger("media-routes");

// Require revalidation on every load so logged-out or revoked sessions receive
// 401 instead of cached private media, while still returning 304 via ETag for
// fast active-session previews.
const CACHE_CONTROL = "private, no-cache, must-revalidate";

const DATA_URI = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s;

/** Message types whose media the details dialog renders in place. */
const INLINE_JOB_TYPES = new Set(["image", "album", "video", "audio", "voice"]);

/**
 * Extensions a browser renders as a picture or a clip and nothing else.
 *
 * An allowlist rather than a list of dangerous extensions, because the
 * dangerous set is open-ended and this one is not: these are the formats the
 * details dialog puts in an `<img>`, a `<video>` or an `<audio>`. `.svg` is
 * absent on purpose — it is markup, not a picture, and that is the whole
 * reason this constant exists.
 */
const INERT_MEDIA_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".bmp",
  ".avif",
  ".mp4",
  ".webm",
  ".mov",
  ".m4v",
  ".mp3",
  ".ogg",
  ".oga",
  ".opus",
  ".wav",
  ".m4a",
  ".aac",
  ".flac",
]);

/**
 * Whether a queued upload may be rendered in this origin's own context.
 *
 * `res.sendFile` types the response from the file's **extension**, and that
 * extension came out of an upload — so a file stored as `.svg` is served as
 * `image/svg+xml`, and an SVG opened as a document on this origin runs script
 * with the operator's session in scope. Neither half of the answer can come
 * from the filename alone, so both are checked:
 *
 * - the **message type**, which this app wrote, says the dialog previews this
 *   at all (a PDF or a spreadsheet is downloaded, as the gallery route beside
 *   this one has always done);
 * - the **extension** must then be one of the inert media formats above, which
 *   is what stops an `image` message carrying markup.
 *
 * Falling through to `attachment` costs nothing for the preview itself:
 * `Content-Disposition` governs navigation, and a browser ignores it for the
 * `<img>`/`<video>` subresource loads the dialog actually makes.
 *
 * @param {string} type the stored message type
 * @param {string} filePath
 * @returns {"inline"|"attachment"}
 */
function jobDisposition(type, filePath) {
  return INLINE_JOB_TYPES.has(type) &&
    INERT_MEDIA_EXTENSIONS.has(path.extname(filePath).toLowerCase())
    ? "inline"
    : "attachment";
}

/**
 * `inline` only for the kinds the gallery actually previews.
 *
 * Everything else — a PDF, an XML file, an archive — is downloaded rather than
 * rendered in the origin's own context. `nosniff` (from helmet) stops the
 * browser second-guessing the type, and `attachment` stops it treating a
 * stored document as a page of this site.
 *
 * @param {string} mimeType
 * @param {string} originalName
 * @returns {string}
 */
function contentDisposition(mimeType, originalName) {
  const previewable = /^(image|video|audio)\//.test(mimeType || "");
  const kind = previewable ? "inline" : "attachment";
  return `${kind}; filename="${encodeURIComponent(originalName)}"`;
}

/**
 * Split a stored `data:` URI into a content type and a decoded buffer.
 *
 * @param {string} value
 * @returns {{contentType: string, body: Buffer}|null}
 */
function decodeDataUri(value) {
  const match = DATA_URI.exec(value || "");
  if (!match) return null;
  const body = Buffer.from(match[2], "base64");
  return body.length > 0 ? { contentType: match[1], body } : null;
}

/**
 * GET /api/media/channel/:jid/avatar
 */
router.get("/channel/:jid/avatar", requireAuth, async (req, res) => {
  try {
    const avatar = await getChannelAvatar(req.params.jid);
    const decoded = avatar && decodeDataUri(avatar.image);
    if (!decoded) return res.status(404).end();

    const etag = `"${avatar.imageId || avatar.updatedAt?.getTime() || decoded.body.length}"`;
    res.set({
      "Content-Type": decoded.contentType,
      "Cache-Control": CACHE_CONTROL,
      ETag: etag,
      // Avatars are user data; keep them out of shared/CDN caches.
      Vary: "Cookie",
    });
    if (req.headers["if-none-match"] === etag) return res.status(304).end();
    return res.send(decoded.body);
  } catch (error) {
    logger.warn({ err: error }, "Failed to serve channel avatar");
    return res.status(404).end();
  }
});

/**
 * GET /api/media/profile/:platform/:peerId/avatar
 *
 * The recipient's real chat photo, for the compose preview header. Served the
 * same way channel avatars are, and for the same reason: base64 inside a JSON
 * response is uncacheable and repeats on every render.
 */
router.get(
  "/profile/:platform/:peerId/avatar",
  requireAuth,
  async (req, res) => {
    try {
      const profile = await getProfileImage({
        platform: req.params.platform,
        peerId: req.params.peerId,
      });
      const decoded = profile && decodeDataUri(profile.image);
      if (!decoded) return res.status(404).end();

      const etag = `"${profile.imageId || profile.updatedAt?.getTime() || decoded.body.length}"`;
      res.set({
        "Content-Type": decoded.contentType,
        "Cache-Control": CACHE_CONTROL,
        ETag: etag,
        Vary: "Cookie",
      });
      if (req.headers["if-none-match"] === etag) return res.status(304).end();
      return res.send(decoded.body);
    } catch (error) {
      logger.warn({ err: error }, "Failed to serve a recipient avatar");
      return res.status(404).end();
    }
  },
);

/**
 * GET /api/media/gallery/:id/file
 *
 * Streamed by `res.sendFile` so range requests work — the gallery previews
 * video, and a browser will not scrub a response it cannot seek.
 */
router.get("/gallery/:id/file", requireAuth, async (req, res) => {
  try {
    const item = await getGalleryRecord(req.params.id);
    if (!item) return res.status(404).end();

    // The path is derived from the stored UUID, never from the request, and
    // galleryFilePath() rejects anything resolving outside the gallery root.
    const filePath = galleryFilePath(item.storedName);
    const etag = `"${item.storedName}"`;
    // Honor conditional revalidation for full-file requests so active sessions
    // get fast 304s while logged-out browsers must re-authenticate (401) and
    // Range requests for video scrubbing still stream via `res.sendFile`.
    if (!req.headers.range && req.headers["if-none-match"] === etag) {
      res.set({
        "Cache-Control": CACHE_CONTROL,
        ETag: etag,
        Vary: "Cookie",
      });
      return res.status(304).end();
    }
    return res.sendFile(filePath, {
      etag: false,
      headers: {
        "Content-Type": item.mimeType,
        "Cache-Control": CACHE_CONTROL,
        ETag: etag,
        Vary: "Cookie",
        "Content-Disposition": contentDisposition(
          item.mimeType,
          item.originalName,
        ),
      },
    });
  } catch (error) {
    logger.warn({ err: error }, "Failed to serve gallery media");
    return res.status(404).end();
  }
});

/**
 * GET /api/media/job/:jobId/file
 *
 * The media a **queued** message is going to send.
 *
 * The gallery route above only answers for media the operator chose to keep,
 * and most scheduled sends do not use it: Compose writes an upload straight
 * into `uploads/` and stores its path on the job. So a scheduled photo had a
 * caption, a type of "image", and no way to see the picture — the one thing an
 * operator wants to check before it goes out.
 *
 * It stops answering once the message is delivered, which is not a limitation
 * to work around: the queue deletes a message's upload after it is sent, so
 * there is genuinely nothing behind the URL. `galleryItemIds` is what survives
 * a send, and the details dialog prefers it.
 *
 * @see src/services/queue.js `cleanupJobMedia`
 */
router.get("/job/:jobId/file", requireAuth, async (req, res) => {
  try {
    const stored = await getJobMediaPath(req.params.jobId);
    if (!stored) return res.status(404).end();

    /**
     * The path comes from the database, but it was written from a request once
     * — so it is checked rather than trusted. `path.relative` answering with a
     * leading `..` (or an absolute path, on a different device) is the only
     * reliable "outside this directory" test; a `startsWith` on the string
     * accepts `/app/state/uploads-elsewhere`.
     */
    const filePath = path.resolve(stored.path);
    const relative = path.relative(config.uploadsDir, filePath);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
      return res.status(404).end();
    }
    try {
      await fs.promises.access(filePath);
    } catch {
      return res.status(404).end();
    }

    return res.sendFile(filePath, {
      headers: {
        // A queued upload can still be edited or replaced, and it is deleted
        // the moment it is sent, so it is not cacheable the way a gallery item
        // is. `no-store` keeps a stale thumbnail out of the details dialog.
        "Cache-Control": "private, no-store",
        // Rendered in this origin only for a previewable message type holding
        // an inert file; everything else downloads. `nosniff` (helmet,
        // app-wide) stops the browser second-guessing the rest.
        "Content-Disposition": jobDisposition(stored.type, filePath),
      },
    });
  } catch (error) {
    logger.warn({ err: error }, "Failed to serve queued media");
    return res.status(404).end();
  }
});

export default router;
