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

import { Router } from "express";
import { createLogger } from "../lib/logger.js";
import { requireAuth } from "../middleware/auth.js";
import { galleryFilePath, getGalleryRecord } from "../services/gallery.js";
import { getProfileImage } from "../services/recipientProfile.js";
import { getChannelAvatar } from "../services/waDirectory.js";

const router = Router();
const logger = createLogger("media-routes");

// Avatars change only when WhatsApp rotates the picture, and the client busts
// the cache with the `?v=<imageId>` query the DTO builds.
const CACHE_CONTROL = "private, max-age=86400, stale-while-revalidate=604800";

const DATA_URI = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s;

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
    return res.sendFile(filePath, {
      headers: {
        "Content-Type": item.mimeType,
        // Gallery files are immutable: editing produces a new item.
        "Cache-Control": "private, max-age=604800, immutable",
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

export default router;
