/**
 * Newsletter (channel) media, and the upstream bug it works around.
 *
 * Lifted out of `services/whatsapp.js` — 1,945 lines and 369 branches at the
 * time of the audit — because none of it touches the live socket's state. Every
 * function here takes what it needs as an argument, which is what made it the
 * safe piece to move first and what makes it readable on its own.
 *
 * The proxy agent comes from `./mediaAgent.js` rather than from the connection
 * service, so this module can use it without importing the socket's state —
 * and cannot reach the rest of that state by accident.
 */

import fs from "node:fs";
// Baileys' own `generateThumbnail` and `getAudioDuration`, not this repo's
// look-alikes: `lib/audioConverter.js` exports a `getAudioDuration` that takes
// a *path*, and `resolveMediaSource` below hands over a Buffer as often as a
// path. They are the implementations this code was written against.
import { generateThumbnail, getAudioDuration } from "baileys";
import { requestThroughAgent } from "../../lib/agentRequest.js";
import { createLogger } from "../../lib/logger.js";
import { waMediaAgent } from "./mediaAgent.js";

const logger = createLogger("newsletter-media");

// ──────────────────────────────────────────────────────────────────────
// Newsletter (channel) media — working around an upstream Baileys bug
// ──────────────────────────────────────────────────────────────────────
// Baileys 7.0.0-rc14 uploads newsletter media unencrypted
// (Utils/messages.ts `getRawMediaUploadData`, gated on `isJidNewsletter`),
// which is the right idea — channel media carries no mediaKey. But the
// rest of the newsletter send path is wrong in three ways, and WhatsApp
// answers with `<ack ... error='479'/>` (smax-invalid): the job looks
// sent, nothing reaches the channel. Verified against whatsmeow's
// `rawUpload`/`sendNewsletter`, which get all three right:
//
//   1. Upload endpoint. `getWAUploadToServer` always builds
//      `https://<host>/mms/<type>/<token>` from MEDIA_PATH_MAP. Channel
//      media must go to `/newsletter/newsletter-<type>/<token>`. The mms
//      endpoint returns an encrypted-media handle (a `…_n.enc` URL) that
//      is not valid inside a plaintext newsletter message.
//   2. `media_id`. The `<message>` node must carry the upload handle
//      (e.g. `wa_channel_audio/flat/…`) returned by that upload. Baileys
//      never sets it.
//   3. `mediatype` placement. It belongs on the inner `<plaintext>` node,
//      not on `<message>`. Baileys computes `extraAttrs.mediatype` but
//      hardcodes the plaintext node's attrs to `{}`.
//
// Only (2) and (3) are reachable through `relayMessage`, and even those
// only partly — `additionalAttributes` lands on `<message>`, which is the
// wrong node for `mediatype`. So for newsletter JIDs we let Baileys build
// the message proto (passing our own uploader), then emit the stanza with
// `sock.sendNode` ourselves. Everything else still goes through
// `sock.sendMessage` untouched.

const DEFAULT_ORIGIN = "https://web.whatsapp.com";

/**
 * Map a generated WAMessage to the `mediatype` attribute value.
 */
export function getMediaTypeAttr(message) {
  if (!message) return null;
  const m =
    message.deviceSentMessage?.message ||
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message;

  if (m.imageMessage) return "image";
  if (m.videoMessage) return m.videoMessage.gifPlayback ? "gif" : "video";
  if (m.audioMessage) return m.audioMessage.ptt ? "ptt" : "audio";
  if (m.documentMessage) return "document";
  if (m.stickerMessage) return "sticker";
  return null;
}

/**
 * Upload a file to WhatsApp's newsletter media endpoint, unencrypted.
 *
 * Drop-in replacement for `sock.waUploadToServer` on the newsletter path;
 * same call signature, plus a `handle` in the result (the `media_id` the
 * outgoing stanza needs).
 *
 * @param {string} filePath - plaintext file staged by prepareWAMessageMedia
 * @param {Object} opts
 * @param {string} opts.mediaType        - image | video | audio | document | sticker
 * @param {string} opts.fileEncSha256B64 - base64 SHA256; plaintext hash here
 */
export async function uploadNewsletterMedia(
  socket,
  filePath,
  { mediaType, fileEncSha256B64 },
) {
  const conn = await socket.refreshMediaConn(false);
  const body = await fs.promises.readFile(filePath);

  // whatsmeow uses base64.URLEncoding over the plaintext SHA256 — URL-safe
  // alphabet, padding kept.
  const token = fileEncSha256B64.replace(/\+/g, "-").replace(/\//g, "_");

  let lastErr;
  for (const { hostname } of conn.hosts) {
    const url =
      `https://${hostname}/newsletter/newsletter-${mediaType}/${encodeURIComponent(token)}` +
      `?auth=${encodeURIComponent(conn.auth)}&token=${encodeURIComponent(token)}`;
    try {
      // The proxy agent matters more here than anywhere: this is an
      // authenticated upload carrying the account's media token, and sending
      // it directly would hand WhatsApp the real IP next to a session that is
      // supposed to be somewhere else.
      const res = await requestThroughAgent(url, {
        method: "POST",
        agent: waMediaAgent(),
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Length": String(body.length),
          Origin: DEFAULT_ORIGIN,
        },
        body,
        // Each host gets its own deadline; without one a silent host makes the
        // loop below hang instead of failing over to the next one.
        timeoutMs: NEWSLETTER_UPLOAD_TIMEOUT_MS,
      });
      const text = res.body.toString("utf8");
      if (res.statusCode < 200 || res.statusCode >= 300) {
        lastErr = new Error(`HTTP ${res.statusCode}: ${text.slice(0, 200)}`);
        logger.warn(
          `Newsletter upload to ${hostname} failed: ${lastErr.message}`,
        );
        continue;
      }
      const json = JSON.parse(text);
      if (!json.url && !json.direct_path) {
        lastErr = new Error(
          `upload response missing url: ${text.slice(0, 200)}`,
        );
        continue;
      }
      return {
        mediaUrl: json.url,
        directPath: json.direct_path,
        handle: json.handle,
      };
    } catch (err) {
      lastErr = err;
      logger.warn(`Newsletter upload to ${hostname} failed: ${err.message}`);
    }
  }

  throw lastErr || new Error("Newsletter media upload failed on all hosts");
}

/** Per-host deadline for a newsletter media upload. */
const NEWSLETTER_UPLOAD_TIMEOUT_MS = 120_000;
/** Deadline and size ceiling for reading remote media back for a thumbnail. */
const MEDIA_PROBE_TIMEOUT_MS = 30_000;
const MEDIA_PROBE_MAX_BYTES = 32 * 1024 * 1024;

/**
 * Resolve message content media into something the thumbnail/duration helpers
 * accept: a local file path (required by ffmpeg for video) or a Buffer.
 * Returns null when the media cannot be inspected cheaply.
 */
async function resolveMediaSource(media, kind) {
  if (Buffer.isBuffer(media)) {
    // ffmpeg needs a real file on disk; images and audio parse from memory
    return kind === "video" ? null : media;
  }

  const url = media?.url;
  if (typeof url !== "string") return null;
  if (!/^https?:\/\//i.test(url)) return url; // local upload path
  if (kind === "video") return null; // would mean downloading the whole video

  // Reading media back means talking to WhatsApp's CDN, so it goes through the
  // connection's proxy agent like every other request to them.
  //
  // The body is read into memory to compute a thumbnail, so its size is capped
  // during the read, not after — an unbounded read is an out-of-memory waiting
  // for a large enough file.
  let res;
  try {
    res = await requestThroughAgent(url, {
      agent: waMediaAgent(),
      timeoutMs: MEDIA_PROBE_TIMEOUT_MS,
      maxBytes: MEDIA_PROBE_MAX_BYTES,
    });
  } catch (error) {
    if (error?.code === "response_too_large") {
      logger.warn(
        { url: url.slice(0, 120) },
        "Skipping media metadata probe — remote file is larger than the cap",
      );
      return null;
    }
    throw error;
  }
  if (res.statusCode !== 200) return null;
  return res.body;
}

/**
 * Fill in the media metadata Baileys skips for channels.
 *
 * `prepareWAMessageMedia` returns from its newsletter branch
 * (Utils/messages.ts:177) as soon as the raw upload finishes — before the block
 * that computes `jpegThumbnail`, width/height and audio `seconds`. Without a
 * thumbnail the recipient sees a grey placeholder with a download button
 * instead of a preview. That branch spreads `...uploadData` into the proto, so
 * anything set here lands in the message and no Baileys patch is needed.
 *
 * Best-effort: a failure here costs a preview, never the message.
 */
export async function enrichNewsletterMedia(content) {
  const kind = ["image", "video", "audio"].find((k) => content?.[k]);
  if (!kind) return content;

  try {
    const source = await resolveMediaSource(content[kind], kind);
    if (!source) return content;

    if (kind === "audio") {
      if (typeof content.seconds === "number") return content;
      return {
        ...content,
        seconds: Math.round(await getAudioDuration(source)),
      };
    }

    if (content.jpegThumbnail) return content;
    const { thumbnail, originalImageDimensions } = await generateThumbnail(
      source,
      kind,
      { logger },
    );
    if (!thumbnail) return content;

    // base64 string, matching what Baileys assigns on the non-newsletter path
    return {
      ...content,
      jpegThumbnail: thumbnail,
      // real dimensions beat the placeholder values the senders pass in
      ...(originalImageDimensions || {}),
    };
  } catch (err) {
    logger.warn(
      { err: err.message, kind },
      "Could not build newsletter media preview",
    );
    return content;
  }
}

export default {
  uploadNewsletterMedia,
  enrichNewsletterMedia,
  getMediaTypeAttr,
};
