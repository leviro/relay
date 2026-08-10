/**
 * WhatsApp Service
 *
 * Core WhatsApp connection and messaging using Baileys v7
 */

import fs from "node:fs";
import path from "node:path";
import makeWASocket, {
  DisconnectReason,
  delay,
  encodeNewsletterMessage,
  fetchLatestBaileysVersion,
  generateMessageIDV2,
  generateThumbnail,
  generateWAMessage,
  generateWAMessageFromContent,
  getAudioDuration,
  getUrlFromDirectPath,
  isJidGroup,
  isJidNewsletter,
  jidNormalizedUser,
  makeCacheableSignalKeyStore,
} from "baileys";
import { executeWMexQuery } from "baileys/lib/Socket/mex.js";
import pino from "pino";
import QRCode from "qrcode";
import { NOTIFICATION_TYPES } from "../events/notificationEvents.js";
import { WEBHOOK_EVENTS } from "../events/webhookEvents.js";
import { contentType, requestThroughAgent } from "../lib/agentRequest.js";
import { waChatKind } from "../lib/chatKind.js";
import {
  buildInteractiveProto,
  buildPollContent,
  nativeFlowNodes,
} from "../lib/interactiveMessage.js";
import { normalizeJid } from "../lib/jid.js";
import { createLogger } from "../lib/logger.js";
import { cachedRasterImage } from "../lib/profileImage.js";
import { maskProxyUrl } from "../lib/proxyUrl.js";
import {
  contactWriteTarget,
  isIndividualJid,
  pushNameUpdate,
  resolveContactIdentity,
} from "../lib/waContactIdentity.js";
import {
  buildGroupUpdate,
  groupUpdatePipeline,
  isSelfParticipant,
  participantLabel,
  selfIdentityKeys,
} from "../lib/waGroupIdentity.js";
import { WaSessionDecryptionError } from "../lib/waSessionCrypto.js";
import { writeAudit } from "../models/AuditLog.js";
import { WaChannel } from "../models/WaChannel.js";
import { WaContact } from "../models/WaContact.js";
import { WaGroup } from "../models/WaGroup.js";

// Models
import { WaSession } from "../models/WaSession.js";
import { clearAuthState, useMongoDBAuthState } from "./baileys_auth.js";
import { createProxyAgent, resolveWaProxy } from "./connectionProxy.js";
import {
  bindStoreToSocket,
  clearContactsCache,
  getContactJidsFromCache,
} from "./contactsStore.js";
import { notify } from "./notifications.js";
import {
  cancelRetry,
  getRetryState,
  handleConnectionFailure,
  resetRetryState,
} from "./retry.js";
import {
  connectionState,
  getConnectionState,
  replaceConnectionState,
  replaceSyncState,
  syncState,
} from "./sessionState.js";
import { notifyConnectionRestored } from "./telegram.js";
import { getDirectoryCounts } from "./waDirectory.js";

export { getConnectionState } from "./sessionState.js";
export {
  getChannels,
  getContacts,
  getDirectoryCounts,
  getGroups,
} from "./waDirectory.js";

const logger = createLogger("whatsapp");

// Global state
let sock = null;
let eventBroadcaster = null;
let connectionStartPromise = null;
let channelSyncPromise = null;
let sessionDeletionInProgress = false;
let sessionGeneration = 0;
let whatsappOperationTail = Promise.resolve();
let lastDirectoryRequestAt = 0;
const directoryWrites = new Set();
const DIRECTORY_REQUEST_MIN_DELAY_MS = 900;
const DIRECTORY_REQUEST_JITTER_MS = 700;
const PROFILE_IMAGE_MAX_BYTES = 256 * 1024;
// How long a history sync may go quiet before it counts as finished. Long
// enough that a slow batch is not mistaken for the end, short enough that the
// page does not sit on a spinner after everything has arrived.
const HISTORY_SYNC_IDLE_MS = 20_000;
let historySyncWatchdog = null;
// The agent the live socket was built with, kept here so the HTTP calls this
// module makes to WhatsApp's CDN leave through the same address the WebSocket
// does. Baileys gets it as `agent`/`fetchAgent`; everything below gets it
// through waMediaAgent().
let activeProxyAgent = null;

/**
 * The agent every outbound request to WhatsApp must use.
 *
 * Throws rather than returning null when a proxy is configured but no agent
 * exists. Falling back to a direct connection is the failure this whole
 * arrangement exists to prevent, and it would be invisible: the media would
 * load, from the wrong IP. `createConnection` already refuses to connect on an
 * unusable proxy for the same reason.
 *
 * @returns {import("node:http").Agent|null} null means "no proxy configured"
 */
function waMediaAgent() {
  if (connectionState.proxy?.enabled && !activeProxyAgent) {
    throw new Error(
      "A WhatsApp proxy is configured but no agent is available — refusing to request media directly",
    );
  }
  return activeProxyAgent;
}

function runWhatsAppOperation(task) {
  const result = whatsappOperationTail.then(task, task);
  whatsappOperationTail = result.catch(() => {});
  return result;
}

function trackDirectoryWrite(task) {
  const promise = Promise.resolve(task)
    .catch((error) => {
      logger.error({ err: error }, "Failed to persist WhatsApp directory data");
    })
    .finally(() => {
      directoryWrites.delete(promise);
    });
  directoryWrites.add(promise);
  return promise;
}

function runDirectoryRequest(task) {
  const execute = async () => {
    if (lastDirectoryRequestAt) {
      const interval =
        DIRECTORY_REQUEST_MIN_DELAY_MS +
        Math.floor(Math.random() * DIRECTORY_REQUEST_JITTER_MS);
      const waitMs = Math.max(
        0,
        lastDirectoryRequestAt + interval - Date.now(),
      );
      if (waitMs) await delay(waitMs);
    }
    lastDirectoryRequestAt = Date.now();
    return task();
  };
  return runWhatsAppOperation(execute);
}

function disconnectStatusCode(error) {
  const dataStatus =
    typeof error?.data === "number" ? error.data : error?.data?.statusCode;
  const value =
    dataStatus ??
    error?.output?.statusCode ??
    error?.statusCode ??
    error?.cause?.output?.statusCode;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function downloadProfileImage(url) {
  if (!url || typeof url !== "string") return null;
  if (url.startsWith("data:image/")) return cachedRasterImage(url);

  try {
    // Through the connection's proxy agent — an avatar comes from WhatsApp's
    // CDN, so fetching it directly would put the account's traffic on two
    // addresses at once. See lib/agentRequest.js for why this is not `fetch`.
    const response = await requestThroughAgent(url, {
      agent: waMediaAgent(),
      timeoutMs: 12_000,
      maxBytes: PROFILE_IMAGE_MAX_BYTES,
    });
    if (response.statusCode !== 200) return null;

    const type = contentType(response);
    if (!type.startsWith("image/") || type === "image/svg+xml") return null;
    if (response.body.length === 0) return null;

    return `data:${type};base64,${response.body.toString("base64")}`;
  } catch (error) {
    if (error?.code !== "response_too_large") {
      logger.warn({ err: error }, "Failed to cache WhatsApp profile image");
    }
    return null;
  }
}

async function fetchOwnProfileImage(socket, jid) {
  if (!jid) return null;
  try {
    const generation = sessionGeneration;
    const url = await runDirectoryRequest(() => {
      if (generation !== sessionGeneration) return null;
      return socket.profilePictureUrl(
        jidNormalizedUser(jid),
        "preview",
        10_000,
      );
    });
    return downloadProfileImage(url);
  } catch (error) {
    if (disconnectStatusCode(error) === 404) {
      logger.debug("Connected WhatsApp account has no profile image");
    } else {
      logger.warn({ err: error }, "Could not load the connected profile image");
    }
    return null;
  }
}
/**
 * Get contacts from cache for status broadcasting.
 * Falls back to database if cache is empty.
 * Always includes own JID to see our own status.
 */
function getStatusJidListFromStore() {
  // Get contacts from the in-memory cache (backed by database)
  const contactJids = getContactJidsFromCache();

  // Add own JID to see our own status
  if (sock?.user?.id) {
    const myJid = jidNormalizedUser(sock.user.id);
    if (!contactJids.includes(myJid)) {
      contactJids.push(myJid);
    }
  }

  // Fallback to database if cache is empty (shouldn't happen but just in case)
  if (contactJids.length <= 1) {
    logger.warn(
      "getStatusJidListFromStore: cache is empty, this is unexpected",
    );
  }

  logger.info(
    `getStatusJidListFromStore: found ${contactJids.length} contacts for status`,
  );
  return contactJids;
}

// Flag to track if connection was manually started from UI
let isManualStart = false;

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
function getMediaTypeAttr(message) {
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
async function uploadNewsletterMedia(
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
async function enrichNewsletterMedia(content) {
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

/**
 * Send `content` to `jid`, using the corrected newsletter path for channel
 * JIDs (see the block above). Behaves like `sock.sendMessage` otherwise.
 *
 * @param {string} jid
 * @param {Object} content - Baileys AnyMessageContent
 * @param {Object} options - Baileys MiscMessageGenerationOptions
 * @returns {Promise<Object>} the full WAMessage
 */
function sendViaSocket(jid, content, options = {}) {
  const generation = sessionGeneration;
  const socket = sock;
  return runWhatsAppOperation(() => {
    if (generation !== sessionGeneration || socket !== sock || !isConnected()) {
      throw new Error(
        "WhatsApp connection changed before the message was sent",
      );
    }
    return sendViaSocketNow(socket, jid, content, options);
  });
}

async function sendViaSocketNow(socket, jid, content, options = {}) {
  if (!isJidNewsletter(jid)) {
    return socket.sendMessage(jid, content, options);
  }

  const userJid = socket.user?.id;
  const messageId = generateMessageIDV2(userJid);

  // Captured from our uploader — Baileys' upload contract has no slot for it.
  let mediaHandle = null;

  const fullMsg = await generateWAMessage(
    jid,
    await enrichNewsletterMedia(content),
    {
      logger,
      userJid,
      messageId,
      upload: async (filePath, uploadOpts) => {
        const res = await uploadNewsletterMedia(socket, filePath, uploadOpts);
        mediaHandle = res.handle;
        return { mediaUrl: res.mediaUrl, directPath: res.directPath };
      },
      ...options,
    },
  );

  const mediatype = getMediaTypeAttr(fullMsg.message);

  await socket.sendNode({
    tag: "message",
    attrs: {
      to: jid,
      id: messageId,
      type: mediatype ? "media" : "text",
      ...(mediaHandle ? { media_id: mediaHandle } : {}),
    },
    content: [
      {
        tag: "plaintext",
        attrs: mediatype ? { mediatype } : {},
        content: encodeNewsletterMessage(fullMsg.message),
      },
    ],
  });

  logger.info(
    { jid, messageId, mediatype, mediaHandle },
    "Sent newsletter message",
  );

  return fullMsg;
}

function extractInviteCode(value) {
  if (!value || typeof value !== "string") return null;
  return value.includes("/") ? value.split("/").filter(Boolean).at(-1) : value;
}

/**
 * Where a channel's avatar actually lives.
 *
 * `newsletterMetadata()` returns the WMex result verbatim, so the picture is
 * at `thread_metadata.picture`, never at a top-level `picture` — and it is
 * `{id, direct_path}`, with no `url`. Reading `metadata.picture.url` therefore
 * always produced `undefined`, and the only remaining source was
 * `profilePictureUrl()`, which WhatsApp answers for a `@newsletter` target
 * slowly if at all. That is why every stored channel had an `imageId` and no
 * image.
 *
 * `direct_path` is a CDN path, so the URL is built the same way Baileys builds
 * one for any other media.
 *
 * @param {object|null} metadata `newsletterMetadata()` output
 * @param {object} rawThread `thread_metadata` from the subscribed list
 * @returns {{id: string|null, url: string|null}}
 */
function newsletterPicture(metadata, rawThread) {
  const candidates = [
    metadata?.thread_metadata?.picture,
    metadata?.picture,
    rawThread?.picture,
    rawThread?.preview,
    metadata?.thread_metadata?.preview,
  ];
  for (const picture of candidates) {
    if (!picture || typeof picture !== "object") continue;
    const directPath = picture.direct_path || picture.directPath || null;
    const url =
      picture.url || (directPath ? getUrlFromDirectPath(directPath) : null);
    if (url || picture.id) return { id: picture.id || null, url };
  }
  return { id: null, url: null };
}

function newsletterText(value) {
  if (typeof value === "string") {
    const text = value.trim();
    return text || null;
  }
  if (!value || typeof value !== "object") return null;
  return newsletterText(value.text);
}

function firstNewsletterText(...values) {
  for (const value of values) {
    const text = newsletterText(value);
    if (text) return text;
  }
  return null;
}

async function synchronizeChannels(socket, generation) {
  const result = await runDirectoryRequest(() => {
    if (generation !== sessionGeneration) return [];
    return executeWMexQuery(
      {},
      "6388546374527196",
      "xwa2_newsletter_subscribed",
      socket.query,
      socket.generateMessageTag,
    );
  });
  if (!Array.isArray(result)) {
    throw new Error("WhatsApp returned an invalid channel directory response");
  }
  const channels = result;
  const channelJids = channels.map((channel) => channel.id).filter(Boolean);
  // Only the avatar *revision* is needed to decide whether to re-download, so
  // the cached base64 payloads stay in MongoDB instead of being pulled into the
  // worker on every sync.
  const existing = channelJids.length
    ? await WaChannel.aggregate([
        { $match: { jid: { $in: channelJids } } },
        {
          $project: {
            jid: 1,
            imageId: 1,
            name: 1,
            role: 1,
            hasImage: { $gt: [{ $strLenCP: { $ifNull: ["$image", ""] } }, 0] },
          },
        },
      ])
    : [];
  const existingByJid = new Map(
    existing.map((channel) => [channel.jid, channel]),
  );
  const saved = [];

  logger.info(
    { count: channels.length },
    "Synchronizing WhatsApp channels sequentially",
  );

  for (const rawChannel of channels) {
    if (generation !== sessionGeneration) return [];
    const jid = rawChannel.id;
    if (!jid) continue;

    const rawThread = rawChannel.thread_metadata || {};
    const viewer = rawChannel.viewer_metadata || {};
    const cached = existingByJid.get(jid);
    let metadata = null;

    try {
      metadata = await runDirectoryRequest(() => {
        if (generation !== sessionGeneration) return null;
        return socket.newsletterMetadata("jid", jid);
      });
    } catch (error) {
      logger.warn(
        { err: error, channelId: jid },
        "Failed to fetch channel metadata",
      );
    }

    const picture = newsletterPicture(metadata, rawThread);
    const imageId = picture.id;
    // `image` stays null unless this run actually downloads a new avatar. A
    // failed metadata call or a rate-limited CDN fetch must never overwrite the
    // avatar already stored for this channel.
    let image = null;
    const hasCachedImage = Boolean(cached?.hasImage);
    const imageChanged = Boolean(imageId) && imageId !== cached?.imageId;

    if (!hasCachedImage || imageChanged) {
      let imageUrl = picture.url;
      if (!imageUrl) {
        // Last resort. WhatsApp answers this for a `@newsletter` target
        // erratically — often only after the 10s timeout — so it runs only
        // when the metadata carried no `direct_path` at all.
        try {
          imageUrl = await runDirectoryRequest(() => {
            if (generation !== sessionGeneration) return null;
            return socket.profilePictureUrl(jid, "preview", 10_000);
          });
        } catch (error) {
          if (disconnectStatusCode(error) === 408) {
            logger.debug(
              { channelId: jid },
              "Channel profile image request timed out; keeping the cached or default icon",
            );
          } else {
            logger.warn(
              { err: error, channelId: jid },
              "Failed to resolve channel profile image",
            );
          }
        }
      }
      if (imageUrl) {
        // The loop is intentionally serial: neither WhatsApp profile queries
        // nor their CDN downloads can fan out in the browser or worker.
        image = (await downloadProfileImage(imageUrl)) || image;
        if (!image) {
          logger.warn(
            { channelId: jid, imageUrl },
            "Channel avatar download returned nothing",
          );
        }
      } else {
        logger.debug(
          { channelId: jid },
          "No avatar source for this channel; keeping the default icon",
        );
      }
    }

    if (generation !== sessionGeneration) return [];

    const name =
      firstNewsletterText(
        metadata?.name,
        metadata?.thread_metadata?.name,
        rawThread.name,
        cached?.name,
      ) || "Unknown Channel";
    const description =
      firstNewsletterText(
        metadata?.description,
        metadata?.thread_metadata?.description,
        rawThread.description,
      ) || null;
    const subscriberCount =
      Number(metadata?.subscribers) || Number(rawThread.subscribers_count) || 0;
    const verification = metadata?.verification || rawThread.verification;
    const inviteCode = extractInviteCode(
      metadata?.invite || rawThread.invite || rawThread.invite_link,
    );

    const update = {
      name,
      description,
      subscriberCount,
      role: viewer.role || cached?.role || "SUBSCRIBER",
      isVerified: verification === "VERIFIED",
      inviteCode,
      isMuted: (metadata?.mute_state || viewer.mute) === "ON",
    };
    // Avatar fields are only written when this run produced a value, so a
    // partial sync leaves the previously cached avatar intact.
    if (image) {
      update.image = image;
      update.imageUpdatedAt = new Date();
    }
    if (imageId) update.imageId = imageId;

    try {
      const savedChannel = await WaChannel.findOneAndUpdate(
        { jid },
        { $set: update },
        {
          upsert: true,
          returnDocument: "after",
          lean: true,
          // Exclude the avatar blob from the write's return value.
          projection: { image: 0 },
        },
      );
      saved.push(savedChannel);
    } catch (error) {
      logger.warn(
        { err: error, channelId: jid },
        "Failed to persist WhatsApp channel; continuing directory sync",
      );
    }
  }

  if (generation !== sessionGeneration) return [];
  if (channelJids.length > 0) {
    await WaChannel.deleteMany({ jid: { $nin: channelJids } });
  } else {
    // An empty directory response is far more often a transient WhatsApp
    // failure than a genuine "you left every channel", and pruning on it wipes
    // every cached channel and avatar. Leave the stored list alone.
    logger.warn(
      "Channel sync returned no channels — skipping prune of stored channels",
    );
  }
  logger.info({ count: saved.length }, "WhatsApp channels synchronized");
  return saved;
}

/**
 * Synchronize newsletters with a one-at-a-time request policy. Repeated UI or
 * reconnect triggers share the same promise instead of starting another run.
 */
export async function fetchChannelsFromWA(socket) {
  if (channelSyncPromise) return channelSyncPromise;
  const activePromise = synchronizeChannels(socket, sessionGeneration);
  channelSyncPromise = activePromise;
  try {
    return await activePromise;
  } catch (error) {
    logger.error({ err: error }, "Error fetching newsletters");
    return [];
  } finally {
    if (channelSyncPromise === activePromise) channelSyncPromise = null;
  }
}

/**
 * Get WhatsApp socket instance
 */
export function getSocket() {
  return sock;
}

/**
 * Check if WhatsApp is connected
 */
export function isConnected() {
  return connectionState.status === "connected" && Boolean(sock);
}

export function isReadyForMessages() {
  return isConnected() && !connectionState.directorySyncing;
}

/**
 * WhatsApp's own receipt levels, from `proto.WebMessageInfo.Status`. Named here
 * rather than compared as bare numbers, because `>= 3` in a receipt handler is
 * unreadable and `>= 4` is indistinguishable from a typo.
 */
const WA_MESSAGE_STATUS = { DELIVERED: 3, READ: 4 };

/** Highest receipt level seen per message id, to suppress duplicate webhooks. */
const lastReceiptStatus = new Map();
const RECEIPT_CACHE_LIMIT = 5_000;

/**
 * Forward worker state to the configured cross-process event broadcaster.
 */
function broadcast(event, data) {
  eventBroadcaster?.publish?.(event, data);
}

/**
 * Declare the history sync finished.
 *
 * WhatsApp's own signal for this is `isLatest` on `messaging-history.set`, and
 * it is not guaranteed to arrive: an account with nothing left to sync — a
 * reconnect, or a freshly paired device on a phone with no history — simply
 * stops sending batches. Waiting for a flag that never comes left the
 * Connections page spinning "Syncing Data…" for the rest of the session, so
 * completion is also reached by {@link armHistorySyncWatchdog}.
 *
 * @param {number} generation the session generation the caller observed
 * @param {string} reason for the log line
 */
function finalizeSync(generation, reason) {
  clearHistorySyncWatchdog();
  if (generation !== sessionGeneration) return;
  if (syncState.isComplete && !syncState.isSyncing) return;

  syncState.isSyncing = false;
  syncState.isComplete = true;
  syncState.progress = 100;
  logger.info(
    {
      reason,
      totalContacts: syncState.contactsCount,
      totalChats: syncState.chatsCount,
      totalMessages: syncState.messagesCount,
    },
    "WhatsApp sync complete",
  );
  broadcast("sync", syncState);
}

function clearHistorySyncWatchdog() {
  if (historySyncWatchdog) {
    clearTimeout(historySyncWatchdog);
    historySyncWatchdog = null;
  }
}

/**
 * Restart the quiet-period timer that ends a history sync WhatsApp never
 * closed. Re-armed by every batch, so the window is measured from the last
 * thing actually received rather than from the start of the connection.
 *
 * The directory pass (contacts, groups, channels) is checked as well: it runs
 * on the same connection and is the slower half, and reporting "complete"
 * while it is still walking the channel list would be wrong in the one way
 * this indicator exists to prevent.
 *
 * @param {number} generation
 */
function armHistorySyncWatchdog(generation) {
  clearHistorySyncWatchdog();
  historySyncWatchdog = setTimeout(() => {
    historySyncWatchdog = null;
    if (generation !== sessionGeneration || !syncState.isSyncing) return;
    if (connectionState.directorySyncing) {
      armHistorySyncWatchdog(generation);
      return;
    }
    finalizeSync(
      generation,
      `no history batch for ${HISTORY_SYNC_IDLE_MS}ms and the directory pass has finished`,
    );
  }, HISTORY_SYNC_IDLE_MS);
  // Never a reason to keep the process alive on its own.
  historySyncWatchdog.unref?.();
}

/**
 * Fire an outbound webhook without making it the caller's problem.
 *
 * Imported lazily so the webhook service — and the Mongo model and BullMQ queue
 * behind it — is only loaded in a process that actually reaches this code, and
 * awaited nowhere: a connection event must not wait on somebody's HTTP endpoint,
 * and a broken integration must never take the WhatsApp socket down with it.
 *
 * @param {string} event a `WEBHOOK_EVENTS` value
 * @param {object} payload
 */
function notifyWebhook(event, payload) {
  import("./webhooks.js")
    .then(({ emitWebhookEvent }) => emitWebhookEvent(event, payload))
    .catch((error) => {
      logger.error({ err: error, event }, "Webhook dispatch failed");
    });
}

/**
 * Update session status in database
 */
async function updateSessionInDb(
  status,
  phoneNumber = null,
  name = null,
  profileImage = undefined,
) {
  try {
    // `updatedAt` is maintained automatically by the schema's timestamps.
    const updateData = { status };

    if (phoneNumber) updateData.phoneNumber = phoneNumber;
    if (name) updateData.name = name;
    if (profileImage !== undefined) updateData.profileImage = profileImage;
    // Persisted, not only broadcast: the Redis publish is fire-and-forget, so
    // an API process that restarts (or that starts after the worker has
    // already failed) would otherwise show a bare "disconnected" with no
    // explanation. This is what `getStatus` seeds from.
    updateData["data.authError"] = connectionState.authError ?? null;

    await WaSession.findOneAndUpdate({ sessionId: "default" }, updateData, {
      upsert: true,
    });
  } catch (error) {
    logger.error({ err: error }, "Failed to update session in database");
  }
}

async function clearWhatsAppDirectory() {
  const [contacts, groups, channels] = await Promise.all([
    WaContact.deleteMany({}),
    WaGroup.deleteMany({}),
    WaChannel.deleteMany({}),
  ]);
  clearContactsCache();
  logger.info(
    {
      contacts: contacts.deletedCount,
      groups: groups.deletedCount,
      channels: channels.deletedCount,
    },
    "Cleared WhatsApp-synchronized directory after logout",
  );
}

/**
 * Delete session files and reset connection
 */
export async function deleteSession() {
  if (sessionDeletionInProgress) {
    logger.debug("Session deletion already in progress");
    return true;
  }
  sessionDeletionInProgress = true;
  sessionGeneration += 1;
  clearHistorySyncWatchdog();
  // A logout is the operator saying stop. A reconnect timer left armed would
  // open a socket with credentials this function is in the middle of deleting.
  cancelRetry();
  const pendingDirectoryTasks = [...directoryWrites];
  if (channelSyncPromise) pendingDirectoryTasks.push(channelSyncPromise);
  channelSyncPromise = null;

  try {
    if (connectionState.status === "logged_out" && !sock) {
      await Promise.allSettled(pendingDirectoryTasks);
      await clearWhatsAppDirectory();
      return true;
    }

    logger.info("Deleting session...");

    // Close existing connection
    if (sock) {
      try {
        await sock.logout();
      } catch (error) {
        // Ignore logout errors - connection may already be closed
        logger.debug(
          "Logout error (expected during forced disconnect):",
          error?.message || "unknown",
        );
      }
      try {
        sock.end();
      } catch (error) {
        // Ignore end errors
        logger.debug("Socket end error:", error?.message || "unknown");
      }
      sock = null;
      activeProxyAgent = null;
    }

    // Delete session from database
    try {
      await WaSession.deleteOne({ sessionId: "default" });
      logger.info("Session data deleted from database");
    } catch (error) {
      logger.error({ err: error }, "Failed to delete session data");
    }

    // Wipe Baileys credentials and signal keys so the next connect starts cold
    // (otherwise startConnection() reloads the revoked creds and gets 401).
    try {
      await clearAuthState();
    } catch (error) {
      logger.error({ err: error }, "Failed to clear Baileys auth state");
    }

    await Promise.allSettled(pendingDirectoryTasks);
    await clearWhatsAppDirectory();

    // Update state
    replaceConnectionState({
      status: "logged_out",
      qr: null,
      phoneNumber: null,
      name: null,
      profileImage: null,
      directorySyncing: false,
      lastConnected: null,
    });

    // Reset sync state
    replaceSyncState({
      isSyncing: false,
      progress: 0,
      contactsCount: 0,
      chatsCount: 0,
      messagesCount: 0,
      isComplete: false,
    });

    await updateSessionInDb("logged_out");
    broadcast("session", {
      status: "logged_out",
      phoneNumber: null,
      name: null,
      profileImage: null,
      directorySyncing: false,
      lastConnected: null,
      sync: syncState,
    });

    return true;
  } finally {
    sessionDeletionInProgress = false;
  }
}

/**
 * Report a session that exists but cannot be decrypted.
 *
 * This is not "no session": the credentials are in MongoDB and the pairing is
 * still live on the phone. Showing a QR code here would be a lie about the
 * cause and would tempt the operator into a re-pair that is not needed once
 * the key is put back. So the state carries a distinct `authError` the
 * Connections page renders as an explanation, and no connect is attempted.
 *
 * @param {WaSessionDecryptionError} error
 */
function reportAuthDecryptionFailure(error) {
  logger.error({ err: error }, "Cannot decrypt the stored WhatsApp session");
  connectionState.status = "disconnected";
  connectionState.qr = null;
  connectionState.directorySyncing = false;
  connectionState.authError = { code: error.code, message: error.message };
  broadcast("session", {
    status: "disconnected",
    directorySyncing: false,
    authError: connectionState.authError,
  });
  void updateSessionInDb("disconnected");
  void notify({
    type: NOTIFICATION_TYPES.SESSION_DISCONNECTED,
    title: "WhatsApp session unreadable",
    body: error.message,
    link: "/session",
  });
}

/**
 * Check if saved session is valid
 *
 * @throws {WaSessionDecryptionError} propagated deliberately — see
 *   {@link reportAuthDecryptionFailure}.
 */
async function isSessionValid() {
  try {
    const { state } = await useMongoDBAuthState();
    // me.id is the ONLY reliable indicator - it's set after a real successful connection
    // signedIdentityKey is created by initAuthCreds() even for new databases
    // registered flag doesn't persist correctly
    const hasUserInfo = !!state.creds?.me?.id;

    logger.debug(
      `Session check: hasUserInfo=${hasUserInfo}, me.id=${
        state.creds?.me?.id || "none"
      }`,
    );

    return hasUserInfo;
  } catch (error) {
    if (error instanceof WaSessionDecryptionError) throw error;
    logger.error({ err: error }, "Error checking session validity");
    return false;
  }
}

/**
 * Initialize WhatsApp service (but don't start connection automatically)
 */
export async function initWhatsApp(broadcaster) {
  eventBroadcaster = broadcaster;

  // Check if we have existing valid session
  let hasValidSession;
  try {
    hasValidSession = await isSessionValid();
  } catch (error) {
    if (!(error instanceof WaSessionDecryptionError)) throw error;
    reportAuthDecryptionFailure(error);
    return null;
  }

  if (hasValidSession) {
    logger.info("Found valid saved session, auto-connecting...");
    // Auto-connect is NOT manual, so we don't set isManualStart
    isManualStart = false;
    try {
      return await startConnection(false);
    } catch (error) {
      // A boot-time failure produces no socket, so no `close` event will ever
      // arrive to start the retry loop — it has to be started here. This is
      // the machine rebooting before its network is up: the session is
      // perfectly good and will connect on the next attempt.
      logger.warn(
        { err: error },
        "Auto-connect failed at start-up, scheduling a retry",
      );
      await handleConnectionFailure(
        error,
        () => startConnection(false),
        deleteSession,
      );
      return null;
    }
  }

  logger.info(
    "No valid session found, waiting for user to start connection from UI...",
  );
  connectionState.status = "disconnected";
  return null;
}

/**
 * Start or restart WhatsApp connection
 * @param {boolean} manual - Whether connection was manually started from UI (default: true)
 */
export async function startConnection(manual = true) {
  if (connectionStartPromise) return connectionStartPromise;
  if (
    sock &&
    ["connecting", "qr", "connected"].includes(connectionState.status)
  ) {
    return sock;
  }

  // Whoever asked for this connection supersedes a pending backoff — an
  // operator clicking Connect should not also get the timer's socket a minute
  // later. The retry loop re-arms itself from the next `close` if this fails.
  if (manual) cancelRetry();

  connectionState.status = "connecting";
  // A previous failure is cleared the moment a new attempt starts, so a fixed
  // key does not leave a stale explanation on the page.
  connectionState.authError = null;
  broadcast("session", { status: "connecting", authError: null });
  connectionStartPromise = createConnection(manual);
  try {
    return await connectionStartPromise;
  } catch (error) {
    if (error instanceof WaSessionDecryptionError) {
      reportAuthDecryptionFailure(error);
      return null;
    }
    connectionState.status = "disconnected";
    broadcast("session", { status: "disconnected", error: error.message });
    throw error;
  } finally {
    connectionStartPromise = null;
  }
}

/**
 * Drop the current socket and open a new one, keeping the pairing.
 *
 * `startConnection` deliberately returns the existing socket when one is
 * already up, so it cannot apply a settings change (a new proxy, say) to a
 * live connection. This is the "use the new settings now" verb: it ends the
 * socket without touching the credentials — no QR scan afterwards — and
 * connects again. `deleteSession` is the destructive one; this is not it.
 *
 * The generation bump first is what stops the closing socket's own
 * `connection.update` handler from racing a reconnect of its own.
 */
export async function reconnect() {
  logger.info("Reconnect requested — closing the current socket");
  sessionGeneration += 1;
  clearHistorySyncWatchdog();
  // The operator is reconnecting now; a backoff timer still counting down
  // would open a second socket on top of the one this is about to create.
  cancelRetry();

  if (sock) {
    try {
      sock.end();
    } catch (error) {
      logger.debug("Socket end error during reconnect:", error?.message);
    }
    sock = null;
    activeProxyAgent = null;
  }

  connectionState.status = "disconnected";
  connectionState.qr = null;
  connectionState.directorySyncing = false;
  broadcast("session", { status: "disconnected" });

  return startConnection(true);
}

async function createConnection(manual = true) {
  // Track if this is a manual start from UI
  isManualStart = manual;
  sessionGeneration += 1;
  channelSyncPromise = null;
  const connectionGeneration = sessionGeneration;
  logger.info("Starting WhatsApp connection...");

  // Get auth state
  const { state, saveCreds } = await useMongoDBAuthState();

  // Get latest Baileys version
  const { version, isLatest } = await fetchLatestBaileysVersion();
  logger.info(
    `Using Baileys version: ${version.join(".")}, isLatest: ${isLatest}`,
  );

  // Resolved fresh on every connect, so a proxy saved in Settings applies on
  // the next reconnect with no process restart. An unusable proxy throws out
  // of createConnection and surfaces on the Connections page — never a silent
  // direct connection, which would expose the IP the proxy exists to hide.
  // A proxy that cannot be resolved or built fails the connect rather than
  // silently going direct — and that failure is exactly the kind an operator
  // needs told, since the symptom is otherwise just "WhatsApp won't connect".
  let proxy;
  let proxyAgent = null;
  try {
    proxy = await resolveWaProxy();
    proxyAgent = proxy.url ? createProxyAgent(proxy.url) : null;
    activeProxyAgent = proxyAgent;
  } catch (error) {
    activeProxyAgent = null;
    void notify({
      type: NOTIFICATION_TYPES.PROXY_FAILED,
      title: "Proxy problem",
      body: error.message,
      link: "/settings/proxy",
    });
    throw error;
  }
  // Recorded on the state so the Connections page can report what this socket
  // was actually built with, rather than what the settings happen to say now.
  // Since an unusable proxy throws above, "connected" plus `enabled` here is
  // proof the traffic went through it.
  connectionState.proxy = {
    enabled: Boolean(proxyAgent),
    urlMasked: proxyAgent ? maskProxyUrl(proxy.url) : null,
  };
  if (proxyAgent) {
    logger.info(`Connecting through proxy ${connectionState.proxy.urlMasked}`);
  }

  // Create socket with v7 configuration
  sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "error" })),
    },
    printQRInTerminal: false,
    logger: pino({ level: "error" }),
    browser: ["WhatsApp Scheduler", "Chrome", "120.0.0"],
    generateHighQualityLinkPreview: false,
    syncFullHistory: true, // Sync more chat history to get contacts from past conversations
    markOnlineOnConnect: false,
    // One agent for both: the WebSocket to WhatsApp and the media
    // uploads/downloads must leave through the same address, or the account
    // shows two IPs at once.
    ...(proxyAgent ? { agent: proxyAgent, fetchAgent: proxyAgent } : {}),
  });

  // Bind contacts store to sock.ev to capture contacts from events
  bindStoreToSocket(sock.ev, {
    isActive: () => connectionGeneration === sessionGeneration,
  });

  // Handle credentials update
  sock.ev.on("creds.update", saveCreds);

  // Handle connection updates
  sock.ev.on("connection.update", async (update) => {
    if (connectionGeneration !== sessionGeneration) return;
    const { connection, lastDisconnect, qr } = update;

    // Handle QR code
    if (qr) {
      logger.info("QR code received");
      connectionState.status = "qr";
      connectionState.qr = null;

      // Generate QR code as data URL
      try {
        const qrDataUrl = await QRCode.toDataURL(qr, {
          width: 300,
          margin: 2,
        });
        connectionState.qr = qrDataUrl;
        broadcast("qr", { qr: qrDataUrl, raw: qr });
      } catch (error) {
        logger.error({ err: error }, "Failed to generate QR code");
        broadcast("qr", { raw: qr });
      }

      // The QR itself is deliberately not in the payload. Anyone holding it can
      // pair their own device to this WhatsApp account, and a webhook body
      // travels to an operator-supplied URL over a channel this app does not
      // control. The event says a QR is waiting; the dashboard shows it.
      notifyWebhook(WEBHOOK_EVENTS.SESSION_QR, {
        status: "qr",
        message: "A new QR code is waiting in the dashboard",
      });

      await updateSessionInDb("qr");
    }

    // Handle connection state
    if (connection === "close") {
      const statusCode = disconnectStatusCode(lastDisconnect?.error);
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      logger.warn(
        `Connection closed. Status code: ${statusCode}, Should reconnect: ${shouldReconnect}`,
      );

      if (!shouldReconnect) {
        if (!sessionDeletionInProgress) await deleteSession();
        return;
      }

      // A failed reconnect closes the socket again, so without this every
      // attempt would announce the disconnection afresh: an overnight outage
      // would be a hundred identical notifications and a hundred webhook
      // deliveries describing one event. The live `broadcast` below still
      // fires each time — that is the page's own state, and it is free.
      const outageAlreadyReported = getRetryState().isRetrying;

      sessionGeneration += 1;
      channelSyncPromise = null;
      clearHistorySyncWatchdog();
      connectionState.status = "disconnected";
      connectionState.qr = null;
      connectionState.directorySyncing = false;
      broadcast("session", {
        status: "disconnected",
        directorySyncing: false,
        error: lastDisconnect?.error?.message,
      });
      if (!outageAlreadyReported) {
        notifyWebhook(WEBHOOK_EVENTS.SESSION_DISCONNECTED, {
          status: "disconnected",
          statusCode,
          willReconnect: true,
          error: lastDisconnect?.error?.message || null,
        });
        void notify({
          type: NOTIFICATION_TYPES.SESSION_DISCONNECTED,
          title: "WhatsApp disconnected",
          body: lastDisconnect?.error?.message || "Reconnecting…",
          link: "/session",
          data: { statusCode: statusCode ?? null },
        });
      }

      await updateSessionInDb("disconnected");

      /*
       * Reconnect. Always — this is not conditional on anything.
       *
       * It used to run only `if (isManualStart)`, meaning only for a session
       * somebody had started by clicking Connect in this process's lifetime.
       * A session restored on worker start-up goes through
       * `startConnection(false)`, so `isManualStart` was false for exactly the
       * case that matters most: the long-lived production connection. The
       * first dropped frame closed it for good, and the log said
       * "Auto-connect failed, waiting for user..." about a connection that had
       * been up and sending for hours. Every queued message then sat there.
       *
       * The socket's own close reason already carries the only distinction
       * that matters, and `handleConnectionFailure` reads it: `loggedOut` is
       * terminal, everything else is transport.
       */
      await handleConnectionFailure(
        lastDisconnect?.error,
        () => startConnection(isManualStart),
        deleteSession,
        { statusCode },
      );
    } else if (connection === "connecting") {
      logger.debug("WhatsApp transport entered the connecting state");
      connectionState.status = "connecting";
      connectionState.directorySyncing = false;
      broadcast("session", { status: "connecting", directorySyncing: false });
      await updateSessionInDb("connecting");
    } else if (connection === "open") {
      logger.info("Connected to WhatsApp!");

      // Reset retry state on successful connection
      resetRetryState();

      // Start sync state - data is being synchronized
      replaceSyncState({
        isSyncing: true,
        progress: 0,
        contactsCount: 0,
        chatsCount: 0,
        messagesCount: 0,
        isComplete: false,
      });
      // Armed before any batch arrives, so an account WhatsApp has nothing to
      // send still reaches "complete" instead of spinning forever.
      armHistorySyncWatchdog(connectionGeneration);

      // Get user info
      const user = sock.user;
      replaceConnectionState({
        status: "connected",
        qr: null,
        phoneNumber: user?.id?.split(":")[0] || user?.id?.split("@")[0],
        name: user?.name || user?.verifiedName,
        profileImage: null,
        directorySyncing: true,
        lastConnected: new Date().toISOString(),
        // Carried through the replace: this is what the live socket was built
        // with in createConnection, and resetting it to the initial `null`
        // would leave the Connections page unable to report the route.
        proxy: connectionState.proxy,
        authError: null,
      });

      broadcast("session", {
        status: "connected",
        phoneNumber: connectionState.phoneNumber,
        name: connectionState.name,
        profileImage: connectionState.profileImage,
        directorySyncing: true,
        // What this socket actually opened through, so the Connections page
        // states a fact rather than repeating a setting.
        proxy: connectionState.proxy,
        authError: null,
        sync: syncState, // Include sync state
      });
      notifyWebhook(WEBHOOK_EVENTS.SESSION_CONNECTED, {
        status: "connected",
        phoneNumber: connectionState.phoneNumber || null,
        name: connectionState.name || null,
        connectedAt: connectionState.lastConnected,
      });
      void notify({
        type: NOTIFICATION_TYPES.SESSION_CONNECTED,
        title: "WhatsApp connected",
        body: connectionState.proxy?.enabled
          ? `Connected as ${connectionState.name || connectionState.phoneNumber || "your account"} through the proxy.`
          : `Connected as ${connectionState.name || connectionState.phoneNumber || "your account"}.`,
        link: "/session",
      });

      await updateSessionInDb(
        "connected",
        connectionState.phoneNumber,
        connectionState.name,
        null,
      );

      const profileImage = await fetchOwnProfileImage(sock, user?.id);
      if (
        profileImage &&
        connectionGeneration === sessionGeneration &&
        connectionState.status === "connected"
      ) {
        connectionState.profileImage = profileImage;
        await updateSessionInDb(
          "connected",
          connectionState.phoneNumber,
          connectionState.name,
          profileImage,
        );
        broadcast("session", {
          status: "connected",
          phoneNumber: connectionState.phoneNumber,
          name: connectionState.name,
          profileImage,
          directorySyncing: true,
          lastConnected: connectionState.lastConnected,
          sync: syncState,
        });
      }

      // Notify via Telegram if retry was in progress
      const retryState = getRetryState();
      if (retryState.attempts > 0) {
        await notifyConnectionRestored();
      }

      // Sync requests remain sequential. Contact rows are repopulated by the
      // contacts/history events bound below after a true logout purge.
      if (connectionGeneration === sessionGeneration) {
        await syncContactsAndGroups();
        await fetchChannelsFromWA(sock);
        if (
          connectionGeneration !== sessionGeneration ||
          connectionState.status !== "connected"
        ) {
          return;
        }
        connectionState.directorySyncing = false;
        // The directory pass was the half the watchdog refuses to finish
        // ahead of, so restart its clock from here rather than from a batch
        // that may have arrived long before this finished.
        if (syncState.isSyncing) armHistorySyncWatchdog(connectionGeneration);
        broadcast("sync", {
          ...syncState,
          directoryUpdatedAt: new Date().toISOString(),
        });
        broadcast("session", {
          status: "connected",
          phoneNumber: connectionState.phoneNumber,
          name: connectionState.name,
          profileImage: connectionState.profileImage,
          directorySyncing: false,
          lastConnected: connectionState.lastConnected,
          sync: syncState,
        });
      }
    }
  });

  // Delivery and read receipts for messages this account sent.
  //
  // Baileys reports them as a status *number* on `messages.update`, and the
  // numbers are cumulative: a read message reports 4, having already reported
  // 3. `lastReceiptStatus` keeps the highest value seen per message so a
  // repeated or out-of-order update does not fire the same webhook twice —
  // WhatsApp re-sends receipts freely, especially after a reconnect.
  sock.ev.on("messages.update", (updates) => {
    if (connectionGeneration !== sessionGeneration) return;

    for (const { key, update } of updates) {
      const status = Number(update?.status);
      if (!key?.fromMe || !key.id || !Number.isFinite(status)) continue;

      const previous = lastReceiptStatus.get(key.id) ?? 0;
      if (status <= previous) continue;
      lastReceiptStatus.set(key.id, status);
      if (lastReceiptStatus.size > RECEIPT_CACHE_LIMIT) {
        // A plain Map iterates in insertion order, so the oldest entry is the
        // first one — enough to bound memory on a long-lived socket.
        lastReceiptStatus.delete(lastReceiptStatus.keys().next().value);
      }

      const event =
        status >= WA_MESSAGE_STATUS.READ
          ? WEBHOOK_EVENTS.MESSAGE_READ
          : status >= WA_MESSAGE_STATUS.DELIVERED
            ? WEBHOOK_EVENTS.MESSAGE_DELIVERED
            : null;
      if (!event) continue;

      notifyWebhook(event, {
        messageId: key.id,
        jid: key.remoteJid || null,
        status,
        at: new Date().toISOString(),
      });
    }
  });

  sock.ev.on("messages.upsert", ({ messages, type }) => {
    if (connectionGeneration !== sessionGeneration) return;
    if (type !== "notify") return;
    for (const msg of messages) {
      if (msg.key?.fromMe) continue;
      logger.debug(`New message from ${msg.key?.remoteJid}`);
      void trackDirectoryWrite(rememberPushName(msg));
    }
  });

  // The contact directory. `contacts.upsert` is the initial set — Baileys 7
  // has no `contacts.set`, and listening for that name silently stored
  // nothing, which is why contacts only ever appeared through the history
  // sync below.
  sock.ev.on("contacts.upsert", (contacts) => {
    if (connectionGeneration !== sessionGeneration) return;
    const individualContacts = contacts.filter((c) =>
      isIndividualJid(c.id || c.jid || c.lid),
    );
    logger.info(
      `contacts.upsert: ${individualContacts.length} of ${contacts.length} are individual contacts`,
    );
    if (individualContacts.length > 0) {
      void trackDirectoryWrite(updateContacts(individualContacts));
    }
  });

  // Handle contacts update
  sock.ev.on("contacts.update", (contacts) => {
    if (connectionGeneration !== sessionGeneration) return;
    const individualContacts = contacts.filter((c) =>
      isIndividualJid(c.id || c.jid || c.lid),
    );
    if (individualContacts.length > 0) {
      void trackDirectoryWrite(updateContacts(individualContacts));
    }
  });

  // Handle messaging history sync (captures contacts from chat history)
  sock.ev.on(
    "messaging-history.set",
    ({ contacts, chats, messages, isLatest, progress }) => {
      if (connectionGeneration !== sessionGeneration) return;
      // Update sync state with counts
      syncState.contactsCount += contacts?.length || 0;
      syncState.chatsCount += chats?.length || 0;
      syncState.messagesCount += messages?.length || 0;

      // Update progress (Baileys may provide progress percentage)
      if (typeof progress === "number") {
        syncState.progress = Math.round(progress);
      } else {
        // Estimate progress based on isLatest
        syncState.progress = isLatest
          ? 100
          : Math.min(syncState.progress + 15, 90);
      }

      logger.info(
        {
          contactsCount: contacts?.length || 0,
          chatsCount: chats?.length || 0,
          messagesCount: messages?.length || 0,
          totalContacts: syncState.contactsCount,
          totalChats: syncState.chatsCount,
          progress: syncState.progress,
          isLatest,
        },
        "Received messaging history sync",
      );

      if (isLatest) {
        finalizeSync(connectionGeneration, "history sync reported isLatest");
      } else {
        // Every batch restarts the watchdog, so the quiet period is measured
        // from the last thing WhatsApp actually sent.
        armHistorySyncWatchdog(connectionGeneration);
        broadcast("sync", syncState);
      }

      // Process contacts from history
      if (contacts && contacts.length > 0) {
        const individualContacts = contacts.filter((c) =>
          isIndividualJid(c.id || c.jid || c.lid),
        );
        if (individualContacts.length > 0) {
          logger.info(
            `Storing ${individualContacts.length} contacts from history sync`,
          );
          void trackDirectoryWrite(updateContacts(individualContacts));
        }
      }
    },
  );

  sock.ev.on("labels.edit", async (label) => {
    try {
      const { Label } = await import("../models/Label.js");
      await Label.findOneAndUpdate(
        { waId: label.id },
        { name: label.name, color: label.color ?? 0 },
        { upsert: true, returnDocument: "after" },
      );
      logger.info(`Label synced: ${label.id} — "${label.name}"`);
    } catch (err) {
      logger.error({ err }, "Failed to sync label");
    }
  });

  // Capture label-chat associations
  sock.ev.on("labels.association", async ({ type, association }) => {
    try {
      const { Label } = await import("../models/Label.js");
      const op =
        type === "add"
          ? { $addToSet: { associatedJids: association.chatId } }
          : { $pull: { associatedJids: association.chatId } };
      await Label.findOneAndUpdate({ waId: association.labelId }, op);
      logger.info(
        `Label association ${type}: label ${association.labelId} ↔ ${association.chatId}`,
      );
    } catch (err) {
      logger.error({ err }, "Failed to sync label association");
    }
  });

  // A group this account was just added to, or just created. Baileys emits
  // this with full metadata; without a listener a new group stayed invisible
  // until the next `groupFetchAllParticipating()`.
  sock.ev.on("groups.upsert", (groups) => {
    if (connectionGeneration !== sessionGeneration) return;
    void trackDirectoryWrite(updateGroups(groups));
  });

  // `groups.update` is a `Partial<GroupMetadata>` — `{id, subject}` for a
  // rename, `{id, announce}` for a permission flip — never a fresh copy.
  // `updateGroups` writes only the fields it carried; see waGroupIdentity.js.
  sock.ev.on("groups.update", (groups) => {
    if (connectionGeneration !== sessionGeneration) return;
    void trackDirectoryWrite(updateGroups(groups));
  });

  // Handle group participants update
  sock.ev.on(
    "group-participants.update",
    async ({ id, participants, action }) => {
      if (connectionGeneration !== sessionGeneration) return;
      // Participants are objects in Baileys 7, so they are labelled rather
      // than joined — `join()` on them prints `[object Object]`.
      const labels = participants.map(participantLabel);
      logger.info(`Group ${id}: ${action} - ${labels.join(", ")}`);
      logEvent("group_participants_update", {
        id,
        participants: labels,
        action,
      });

      // Baileys folds leaving into `remove`, so this covers both being removed
      // and walking out. Refreshing is not an option once it happens:
      // `groupMetadata()` answers 403, the row keeps whatever `canSend` it had
      // and goes on offering a group WhatsApp will refuse — and no resync can
      // clear it either, since `groupFetchAllParticipating()` only returns
      // groups this account is still in.
      const selfKeys = selfIdentityKeys(sock?.user);
      if (
        action === "remove" &&
        participants.some((p) => isSelfParticipant(p, selfKeys))
      ) {
        logger.info(`Left group ${id}; dropping it from the directory`);
        await trackDirectoryWrite(
          WaGroup.deleteOne({ jid: id }).catch((error) => {
            logger.error({ err: error }, `Failed to forget group ${id}`);
          }),
        );
        return;
      }

      // Refresh group info
      try {
        const generation = sessionGeneration;
        const groupMetadata = await runDirectoryRequest(() => {
          if (generation !== sessionGeneration) return null;
          return sock.groupMetadata(id);
        });
        if (groupMetadata) {
          await trackDirectoryWrite(updateGroups([groupMetadata]));
        }
      } catch (error) {
        logger.error({ err: error }, "Failed to refresh group metadata");
      }
    },
  );

  return sock;
}

/**
 * Sync contacts and groups from WhatsApp
 */
async function syncContactsAndGroups() {
  if (!sock) return;

  try {
    // Fetch groups
    const generation = sessionGeneration;
    await runDirectoryRequest(() => {
      if (generation !== sessionGeneration) return {};
      return sock.groupFetchAllParticipating();
    });
    // Baileys emits `groups.update` synchronously from
    // groupFetchAllParticipating(). The event handler above owns persistence;
    // wait for that write rather than storing and logging the same rows twice.
    await Promise.allSettled([...directoryWrites]);
  } catch (error) {
    logger.error({ err: error }, "Failed to sync contacts/groups");
  }
}

/**
 * Store contacts, keyed by whichever identity WhatsApp gave us.
 *
 * Every field is written conditionally. A `contacts.update` carries only what
 * changed — often a single `imgUrl` — and unconditional `$set`s would blank
 * the name and number the history sync had already established. `notify` (the
 * push name) is the same: it is the fallback display name for someone who is
 * not in the address book, so a payload that omits it must not erase it.
 *
 * @param {object[]} contacts
 */
async function updateContacts(contacts) {
  if (!contacts || contacts.length === 0) return;

  const operations = [];
  for (const contact of contacts) {
    try {
      const identity = resolveContactIdentity(contact);
      const target = contactWriteTarget(identity);
      if (!target) continue;

      const set = {};
      if (identity.lid) set.lid = identity.lid;
      if (identity.phoneNumber) set.phoneNumber = identity.phoneNumber;
      const name = contact.name || contact.verifiedName || null;
      if (name) set.name = name;
      if (contact.notify) set.notify = contact.notify;
      if (contact.status) set.status = contact.status;
      // A picture notification says only that the photo changed or went away,
      // never what it changed to; `"removed"` is the one of the two that
      // carries information, and it clears the stored URL.
      if (contact.imgUrl === "removed") set.imgUrl = null;
      else if (contact.imgUrl && contact.imgUrl !== "changed") {
        set.imgUrl = contact.imgUrl;
      }
      if (contact.verifiedName) set.isBusiness = true;

      operations.push({
        updateOne: {
          filter: target.filter,
          update: target.rekeyTo
            ? { $set: { ...set, jid: target.rekeyTo } }
            : { $set: set, $setOnInsert: { jid: identity.jid } },
          upsert: true,
        },
      });
    } catch (error) {
      logger.error({ err: error }, `Failed to update contact ${contact?.id}`);
    }
  }

  if (operations.length === 0) return;
  try {
    // One round trip instead of N. A history sync delivers contacts in
    // batches of hundreds, and `ordered: false` keeps one bad row — a
    // duplicate key from a contact seen under both identities in the same
    // batch — from discarding the rest.
    const result = await WaContact.bulkWrite(operations, { ordered: false });
    logger.info(
      {
        matched: result.matchedCount,
        upserted: result.upsertedCount,
        modified: result.modifiedCount,
      },
      `Stored ${operations.length} contacts in MongoDB`,
    );
  } catch (error) {
    logger.error({ err: error }, "Failed to store a batch of contacts");
  }
}

/**
 * Persist the push name an inbound message carried. The decision of what is
 * worth storing is {@link pushNameUpdate}; this is only the write.
 *
 * @param {object} message a Baileys message
 */
function rememberPushName(message) {
  const update = pushNameUpdate(message);
  if (!update) return;

  // Same rule as `updateContacts`: a LID-addressed sender has to find the row
  // the phone-number sync built, not fork one beside it.
  const target = contactWriteTarget({ jid: update.jid, lid: update.set.lid });
  if (!target) return;

  return WaContact.updateOne(
    target.filter,
    target.rekeyTo
      ? { $set: { ...update.set, jid: target.rekeyTo } }
      : { $set: update.set, $setOnInsert: { jid: update.jid } },
    { upsert: true },
  ).catch((error) => {
    logger.debug({ err: error }, "Could not store an inbound push name");
  });
}

/**
 * Store groups, writing only what the payload actually said.
 *
 * The decisions are all in {@link buildGroupUpdate} — which fields a payload
 * carried, and whether this account is an admin of the group, which is the
 * question `canSend` turns on. This is the write.
 *
 * A partial update never upserts: it names a group we may not have, and
 * creating a row from `{id, inviteCode}` would put a nameless entry in every
 * picker. Only full metadata — `groups.upsert`, `groupMetadata()`,
 * `groupFetchAllParticipating()` — creates rows.
 *
 * @param {object[]} groups `GroupMetadata` or `Partial<GroupMetadata>` values
 */
async function updateGroups(groups) {
  if (!groups || groups.length === 0) return;

  const selfKeys = selfIdentityKeys(sock?.user);
  const operations = [];
  for (const group of groups) {
    try {
      const update = buildGroupUpdate(group, selfKeys);
      if (!update || Object.keys(update.fields).length === 0) continue;
      operations.push({
        updateOne: {
          filter: { jid: update.jid },
          update: groupUpdatePipeline(update.fields),
          upsert: update.isFullMetadata,
        },
      });
    } catch (error) {
      logger.error({ err: error }, `Failed to update group ${group?.id}`);
    }
  }

  if (operations.length === 0) return;
  try {
    // `timestamps: false` because the pipeline maintains `createdAt` and
    // `updatedAt` itself — Mongoose cannot add them to a pipeline update.
    const result = await WaGroup.bulkWrite(operations, {
      ordered: false,
      timestamps: false,
    });
    logger.info(
      {
        matched: result.matchedCount,
        upserted: result.upsertedCount,
        modified: result.modifiedCount,
      },
      `Stored ${operations.length} group updates in MongoDB`,
    );
  } catch (error) {
    logger.error({ err: error }, "Failed to store a batch of groups");
  }
}

/**
 * Log event to database
 */
function logEvent(eventType, metadata, level = "info") {
  try {
    writeAudit({
      action: `wa.${eventType}`,
      category: "system",
      details: metadata,
      result: level === "error" ? "failure" : "success",
    }).catch(() => {});
  } catch (err) {
    logger.error({ err }, "Failed to log event");
  }
}

/**
 * Send a text message
 */
export async function sendTextMessage(jid, text) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  const messageContent = { text };
  const sendOptions = {};

  // For status broadcast, we need to specify who can see the status
  if (jid === "status@broadcast") {
    // Get contacts from in-memory store (not database - store has real-time data)
    const statusJidList = getStatusJidListFromStore();

    if (statusJidList.length === 0) {
      logger.warn(
        "No contacts found for status broadcast, status may not be visible",
      );
    }

    sendOptions.statusJidList = statusJidList;
    sendOptions.broadcast = true;
    logger.info(`Sending text status to ${statusJidList.length} contacts`);
  }

  const result = await sendViaSocket(jid, messageContent, sendOptions);
  logger.info(`Text message sent to ${jid}`);
  return result;
}

/**
 * Send a poll.
 *
 * Polls are the one interactive format Baileys builds itself — it generates
 * the message secret that later lets it decrypt votes — so this goes through
 * the ordinary send path rather than `relayMessage`.
 *
 * @param {string} jid
 * @param {{name: string, options: string[], selectableCount?: number}} poll
 * @returns {Promise<object>} the full WAMessage
 */
export async function sendPollMessage(jid, poll) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }
  const result = await sendViaSocket(jid, buildPollContent(poll));
  logger.info({ jid }, "Poll sent");
  return result;
}

/**
 * Send a buttons message or a list menu.
 *
 * Neither can go through `sendMessage`: Baileys' content builder has no sugar
 * for `interactiveMessage`, and its sender never attaches the binary nodes the
 * official client emits. So the message is generated from raw content and
 * relayed by hand with those nodes — `relayMessage`'s `additionalNodes` is a
 * documented option, so this needs no fork and no patch.
 *
 * A missing or malformed node fails **silently**: the message is delivered
 * with the interactive payload stripped and the recipient sees only the body
 * text. There is no error to catch, which is why the node shape is asserted in
 * `tests/interactiveMessage.test.js` rather than trusted.
 *
 * @param {string} jid
 * @param {"buttons"|"list"} type
 * @param {object} payload already normalized by `normalizeInteractivePayload`
 * @returns {Promise<object>} the generated WAMessage
 */
export async function sendInteractiveMessage(jid, type, payload) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }
  // A channel cannot render native flow, and relaying one there produces an
  // empty bubble rather than an error — refuse it where the caller can see it.
  if (isJidNewsletter(jid)) {
    throw new Error(
      "Buttons and list menus cannot be sent to a WhatsApp channel",
    );
  }

  const content = buildInteractiveProto(type, payload);
  const generation = sessionGeneration;
  const socket = sock;

  return runWhatsAppOperation(async () => {
    if (generation !== sessionGeneration || socket !== sock || !isConnected()) {
      throw new Error(
        "WhatsApp connection changed before the message was sent",
      );
    }

    const userJid = socket.authState?.creds?.me?.id ?? socket.user?.id;
    if (!userJid) throw new Error("WhatsApp session has no authenticated user");

    const fullMsg = generateWAMessageFromContent(jid, content, {
      userJid,
      messageId: generateMessageIDV2(userJid),
      timestamp: new Date(),
    });

    await socket.relayMessage(jid, fullMsg.message, {
      messageId: fullMsg.key.id,
      additionalAttributes: {},
      additionalNodes: nativeFlowNodes(isJidGroup(jid)),
    });

    logger.info({ jid, type }, "Interactive message sent");
    return fullMsg;
  });
}

/**
 * Send an image message
 */
export async function sendImageMessage(jid, imagePath, caption = "") {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  // Determine mimetype from file extension
  const ext = path.extname(imagePath).toLowerCase();
  const mimetypeMap = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp",
  };
  const mimetype = mimetypeMap[ext] || "image/jpeg";

  // FIX: Use { url: path } instead of readFileSync buffer.
  // Baileys will upload the file via stream — recipients can download correctly.
  const messageContent = {
    image: { url: imagePath },
    caption,
    mimetype,
    width: 1024,
    height: 1024,
  };
  const sendOptions = {};

  if (jid === "status@broadcast") {
    const statusJidList = getStatusJidListFromStore();
    if (statusJidList.length === 0) {
      logger.warn(
        "No contacts found for status broadcast, status may not be visible",
      );
    }
    sendOptions.statusJidList = statusJidList;
    sendOptions.broadcast = true;
    sendOptions.backgroundColor = "#000000";
    sendOptions.font = 1;
    logger.info(`Sending image status to ${statusJidList.length} contacts`);
  }

  const result = await sendViaSocket(jid, messageContent, sendOptions);
  logger.info(`Image message sent to ${jid}`);
  return result;
}

/**
 * Send a video message
 */
export async function sendVideoMessage(jid, videoPath, caption = "") {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  let actualVideoPath = videoPath;

  // For status broadcast, trim video to WhatsApp's 90s status cap.
  if (jid === "status@broadcast") {
    const { trimVideoForStatus } = await import("../lib/videoProcessor.js");
    actualVideoPath = await trimVideoForStatus(videoPath, 90);
    logger.info(`Using video path for status: ${actualVideoPath}`);
  }

  // FIX: Use { url: path } instead of readFileSync buffer.
  // Determine mimetype from file extension
  const ext = path.extname(actualVideoPath).toLowerCase();
  const mimetypeMap = {
    ".mp4": "video/mp4",
    ".mkv": "video/x-matroska",
    ".avi": "video/x-msvideo",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
  };
  const mimetype = mimetypeMap[ext] || "video/mp4";

  const messageContent = {
    video: { url: actualVideoPath },
    caption,
    mimetype,
  };
  const sendOptions = {};

  if (jid === "status@broadcast") {
    const statusJidList = getStatusJidListFromStore();
    if (statusJidList.length === 0) {
      logger.warn(
        "No contacts found for status broadcast, status may not be visible",
      );
    }
    sendOptions.statusJidList = statusJidList;
    sendOptions.broadcast = true;
    sendOptions.backgroundColor = "#000000";
    logger.info(`Sending video status to ${statusJidList.length} contacts`);
  }

  const result = await sendViaSocket(jid, messageContent, sendOptions);
  logger.info(`Video message sent to ${jid}`);
  return result;
}

/**
 * Send multiple images and/or videos as a grouped album (WhatsApp gallery).
 *
 * Uses the Baileys 7.x album protocol: a parent `albumMessage` carrying
 * `expectedImageCount` / `expectedVideoCount`, followed by one child media
 * message per item that references the parent via `albumParentKey`.
 *
 * @param {string}   jid        - Recipient JID (individual, group, channel, status)
 * @param {string[]} mediaPaths - Absolute file paths, images and/or videos
 * @param {string}   caption    - Caption attached to the first child
 */
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp"]);
const VIDEO_EXTS = new Set([".mp4", ".mkv", ".avi", ".mov", ".webm"]);
const IMAGE_MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
};
const VIDEO_MIME = {
  ".mp4": "video/mp4",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
};

export async function sendMediaAlbum(jid, mediaPaths, caption = "") {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }
  if (!mediaPaths || mediaPaths.length === 0) {
    throw new Error("At least one media path is required for an album");
  }
  if (mediaPaths.length < 2) {
    // baileys requires a minimum of 2 media items for an album
    throw new Error("Album requires at least 2 image/video items");
  }

  // Upstream Baileys does NOT accept `{ album: [...] }` — that array shape was
  // the old fork's. Here `album` is `{ expectedImageCount, expectedVideoCount }`
  // and produces an empty *parent* `albumMessage`; each media item is then sent
  // as its own message carrying `albumParentKey`, which becomes
  // messageContextInfo.messageAssociation.parentMessageKey. Sending every part
  // through sendViaSocket keeps the newsletter fixes (plaintext upload endpoint,
  // media_id, mediatype) applied to album children too.
  const items = mediaPaths.map((p, i) => {
    const ext = path.extname(p).toLowerCase();
    const childCaption = i === 0 && caption ? caption : undefined;
    if (IMAGE_EXTS.has(ext)) {
      return {
        image: { url: p },
        mimetype: IMAGE_MIME[ext],
        caption: childCaption,
      };
    }
    if (VIDEO_EXTS.has(ext)) {
      return {
        video: { url: p },
        mimetype: VIDEO_MIME[ext],
        caption: childCaption,
      };
    }
    throw new Error(`Album supports only images and videos — got ${ext}`);
  });

  const imageCount = items.filter((m) => m.image).length;
  const videoCount = items.filter((m) => m.video).length;

  const parent = await sendViaSocket(jid, {
    album: {
      expectedImageCount: imageCount,
      expectedVideoCount: videoCount,
    },
  });

  const albumParentKey = parent?.key;
  if (!albumParentKey?.id) {
    throw new Error("Album parent message has no key — cannot anchor children");
  }

  // 500 ms between children is a safe balance for albums (small intentional
  // batches). For larger broadcast loops (campaigns), use 1500 ms+ via callers.
  const children = [];
  for (const item of items) {
    children.push(await sendViaSocket(jid, { ...item, albumParentKey }));
    await delay(500);
  }

  logger.info(
    `Album (${imageCount} images, ${videoCount} videos) sent to ${jid}`,
  );
  return { ...parent, albumChildren: children };
}

/**
 * Send an audio message
 * @param {string} jid - Recipient JID
 * @param {string} audioPath - Path to audio file
 * @param {boolean} ptt - Push-to-talk (voice note) mode
 */
export async function sendAudioMessage(jid, audioPath, ptt = false) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  // For status, force ptt to true
  const isStatus = jid === "status@broadcast";
  const actualPtt = isStatus ? true : ptt;

  logger.info(
    `Preparing audio message from ${audioPath} (ptt: ${actualPtt}, isStatus: ${isStatus})`,
  );

  // Import audio converter
  const { convertToOpus, getAudioDuration } = await import(
    "../lib/audioConverter.js"
  );

  // Convert audio to OGG Opus for WhatsApp compatibility
  logger.info(`Converting audio to OGG Opus format...`);
  const convertedPath = await convertToOpus(audioPath);
  logger.info(`Conversion result: ${convertedPath}`);

  // Get audio duration (required by WhatsApp) - must be integer
  const rawDuration = await getAudioDuration(convertedPath);
  let seconds = Math.ceil(rawDuration) || 1; // Ensure integer, minimum 1

  // For status, enforce 60-second max limit
  if (isStatus && seconds > 60) {
    logger.warn(
      `Status audio duration ${seconds}s exceeds 60s limit, will be trimmed`,
    );
    // Re-convert with duration limit
    const { trimAudioForStatus } = await import("../lib/audioConverter.js");
    const trimmedPath = await trimAudioForStatus(convertedPath, 60);
    if (trimmedPath !== convertedPath) {
      // Clean up the original converted file
      if (fs.existsSync(convertedPath)) {
        try {
          fs.unlinkSync(convertedPath);
        } catch (_e) {
          /* ignore */
        }
      }
    }
    seconds = 60;
    logger.info(`Audio trimmed to 60 seconds for status`);
  }

  logger.info(`Audio duration: ${seconds} seconds`);

  // Mimetype for Opus audio
  const mimetype = "audio/ogg; codecs=opus";

  logger.info(
    `Sending audio with mimetype: ${mimetype}, duration: ${seconds}s, ptt: ${actualPtt}`,
  );

  // Build message options with URL (more reliable than buffer)
  const messageOptions = {
    audio: { url: convertedPath }, // Use URL for reliability
    mimetype,
    ptt: !!actualPtt, // Voice note mode
    seconds, // Duration - must be integer
  };

  // For status broadcast, add statusJidList and a backgroundColor so the
  // recipient client renders the audio-status bubble. Without
  // backgroundColor the fork (and upstream Baileys) skips computing
  // backgroundArgb on the audioMessage proto, and the status entry never
  // appears for recipients (see Utils/messages.js:167).
  const sendOptions = {};
  if (isStatus) {
    const statusJidList = getStatusJidListFromStore();
    if (statusJidList.length === 0) {
      logger.warn("No contacts found for audio status broadcast");
    }
    sendOptions.statusJidList = statusJidList;
    sendOptions.broadcast = true;
    sendOptions.backgroundColor = "#000000";
    logger.info(`Sending audio status to ${statusJidList.length} contacts`);
  }

  const result = await sendViaSocket(jid, messageOptions, sendOptions);
  logger.info(
    `Audio message sent to ${jid} (mimetype: ${mimetype}, ptt: ${actualPtt}, seconds: ${seconds})`,
  );

  // Clean up converted file AFTER message is sent
  if (convertedPath !== audioPath && fs.existsSync(convertedPath)) {
    try {
      fs.unlinkSync(convertedPath);
      logger.debug(`Cleaned up converted audio: ${convertedPath}`);
    } catch (e) {
      logger.warn(`Failed to cleanup converted audio: ${e.message}`);
    }
  }

  return result;
}

/**
 * Send a document message
 * @param {string} jid - Recipient JID
 * @param {string} documentPath - Path to document file
 * @param {string} caption - Optional caption
 * @param {string} filename - Optional filename to display
 */
export async function sendDocumentMessage(
  jid,
  documentPath,
  caption = "",
  filename = null,
) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  const displayFilename = filename || path.basename(documentPath);

  // Detect mimetype from extension
  const ext = path.extname(documentPath).toLowerCase();
  const mimetypes = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx":
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx":
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx":
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt": "text/plain",
  };
  const mimetype = mimetypes[ext] || "application/octet-stream";

  const result = await sendViaSocket(jid, {
    document: { url: documentPath },
    mimetype,
    fileName: displayFilename,
    caption,
  });
  logger.info(`Document message sent to ${jid} (${displayFilename})`);
  return result;
}

/**
 * Send message from URL
 */
export async function sendMediaFromUrl(jid, type, url, caption = "") {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  let message;
  switch (type) {
    case "image":
      message = { image: { url }, caption };
      break;
    case "video":
      message = { video: { url }, caption };
      break;
    case "audio":
      message = { audio: { url }, mimetype: "audio/mpeg" };
      break;
    default:
      throw new Error(`Unsupported media type: ${type}`);
  }

  const result = await sendViaSocket(jid, message);
  logger.info(`${type} message from URL sent to ${jid}`);
  return result;
}

/**
 * Normalize JID to proper format
 */
export { normalizeJid } from "../lib/jid.js";

/**
 * The profile picture and header metadata for one chat.
 *
 * Goes through `runDirectoryRequest` like every other lookup here: a profile
 * query is a real request to WhatsApp, and the pacing that keeps the directory
 * sync from looking like a scraper applies to a preview just as much.
 *
 * Presence is deliberately not fetched. WhatsApp only reports it after an
 * explicit `presenceSubscribe`, only for individual chats, and only when the
 * other account's privacy settings permit — see lib/presence.js. Subscribing
 * on every preview would be an action taken against the account for a cosmetic
 * gain, so the header shows the counts we already hold instead.
 *
 * @param {string} jid
 * @returns {Promise<{kind: string, name: string|null, memberCount: number|null,
 *   image: string|null, imageId: string|null}>}
 */
export async function fetchChatProfile(jid) {
  if (!isConnected()) throw new Error("WhatsApp is not connected");

  const normalized = normalizeJid(jid);
  if (!normalized) throw new Error("Invalid target");

  const generation = sessionGeneration;
  const kind = waChatKind(normalized);

  let image = null;
  try {
    const url = await runDirectoryRequest(() => {
      if (generation !== sessionGeneration || !isConnected()) return null;
      return sock.profilePictureUrl(normalized, "preview", 10_000);
    });
    image = await downloadProfileImage(url);
  } catch (error) {
    // 404 is "no profile picture", which is a letter avatar and not a failure.
    if (disconnectStatusCode(error) !== 404) {
      logger.debug(
        { err: error, jid: normalized },
        "No WhatsApp profile image",
      );
    }
  }

  let name = null;
  let memberCount = null;
  if (kind === "group") {
    try {
      const metadata = await runDirectoryRequest(() => {
        if (generation !== sessionGeneration || !isConnected()) return null;
        return sock.groupMetadata(normalized);
      });
      name = metadata?.subject || null;
      memberCount = metadata?.participants?.length || null;
    } catch (error) {
      logger.debug(
        { err: error, jid: normalized },
        "No WhatsApp group metadata",
      );
    }
  }

  return {
    kind: kind === "status" || kind === "unknown" ? "unknown" : kind,
    name,
    memberCount,
    image,
    // WhatsApp exposes no photo id here, so the image itself dates the cache.
    imageId: image ? String(image.length) : null,
  };
}

/**
 * Check if JID exists on WhatsApp
 */
export async function isOnWhatsApp(jid) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  const normalized = normalizeJid(jid);
  if (!normalized) return false;

  try {
    const generation = sessionGeneration;
    const [result] = await runDirectoryRequest(async () => {
      if (generation !== sessionGeneration || !isConnected()) {
        throw new Error("WhatsApp is not connected");
      }
      return sock.onWhatsApp(normalized.split("@")[0]);
    });
    return result?.exists || false;
  } catch (error) {
    logger.error({ err: error }, `Failed to check if ${jid} is on WhatsApp`);
    return false;
  }
}

/**
 * Get all contacts from database
 */
/**
 * Refresh contacts and groups from WhatsApp
 */
export async function refreshData() {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  const generation = sessionGeneration;
  connectionState.directorySyncing = true;
  broadcast("session", { status: "connected", directorySyncing: true });
  try {
    await syncContactsAndGroups();
    await fetchChannelsFromWA(sock);
  } finally {
    if (
      generation === sessionGeneration &&
      connectionState.status === "connected"
    ) {
      connectionState.directorySyncing = false;
      broadcast("sync", {
        ...syncState,
        directoryUpdatedAt: new Date().toISOString(),
      });
      broadcast("session", { status: "connected", directorySyncing: false });
    }
  }
  // Counted in MongoDB — the caller only wants totals, not three full lists.
  return getDirectoryCounts();
}

/**
 * Edit an already-delivered text message in place.
 *
 * WhatsApp models an edit as a new message that points at the original's key,
 * which is why this needs the stored `messageKey` and not just the JID. Only
 * the body is replaceable: there is no protocol for swapping the media of a
 * sent message, and a status update cannot be edited at all.
 *
 * The 15-minute window is WhatsApp's, not ours. Past it the server accepts the
 * message and silently drops the edit, so the caller must gate on age — see
 * `EDIT_WINDOW_MS` in `services/messageRevisions.js`.
 *
 * @param {string} jid
 * @param {Object} messageKey the key returned by the original send
 * @param {string} text the replacement body, already rendered for WhatsApp
 * @returns {Promise<Object>} the edit message
 */
export async function editMessage(jid, messageKey, text) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }
  if (!messageKey?.id) {
    throw new Error("Message key is required");
  }
  if (!text) {
    throw new Error("Replacement text is required");
  }
  if (jid === "status@broadcast") {
    throw new Error("A status update cannot be edited");
  }

  const result = await sendViaSocket(jid, { text, edit: messageKey });
  logger.info({ jid, id: messageKey.id }, "Message edited");
  return result;
}

/**
 * Delete a message using its message key
 * @param {string} jid - The JID where the message was sent
 * @param {Object} messageKey - The message key object returned from sendMessage
 */
export async function deleteMessage(jid, messageKey) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  if (!messageKey) {
    throw new Error("Message key is required");
  }
  const generation = sessionGeneration;
  const socket = sock;
  const sendDelete = (payload, options) =>
    runWhatsAppOperation(() => {
      if (
        generation !== sessionGeneration ||
        socket !== sock ||
        !isConnected()
      ) {
        throw new Error("WhatsApp connection changed before deletion");
      }
      return socket.sendMessage(jid, payload, options);
    });

  // For status messages, we need special handling with participant JID
  if (jid === "status@broadcast") {
    const myJid = jidNormalizedUser(sock.user.id);
    const statusJidList = getStatusJidListFromStore();

    const deletePayload = {
      delete: {
        remoteJid: jid,
        fromMe: true,
        id: messageKey.id,
        participant: myJid, // Required for status deletion
      },
    };

    const result = await sendDelete(deletePayload, { statusJidList });
    logger.info(`Status message deleted, id: ${messageKey.id}`);
    return result;
  }

  // Regular message deletion
  const result = await sendDelete({ delete: messageKey });
  logger.info(`Message deleted from ${jid}`);
  return result;
}

export default {
  initWhatsApp,
  startConnection,
  deleteSession,
  getConnectionState,
  getSocket,
  isConnected,
  sendTextMessage,
  sendPollMessage,
  sendInteractiveMessage,
  sendImageMessage,
  sendVideoMessage,
  sendAudioMessage,
  sendMediaFromUrl,
  deleteMessage,
  editMessage,
  normalizeJid,
  isOnWhatsApp,
  getDirectoryCounts,
  refreshData,
};
