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
  getAudioDuration,
  isJidNewsletter,
  jidNormalizedUser,
  makeCacheableSignalKeyStore,
} from "baileys";
import { executeWMexQuery } from "baileys/lib/Socket/mex.js";
import pino from "pino";
import QRCode from "qrcode";

import { createLogger } from "../lib/logger.js";
import { WaChannel } from "../models/WaChannel.js";
import { WaContact } from "../models/WaContact.js";
import { WaGroup } from "../models/WaGroup.js";

// Models
import { WaSession } from "../models/WaSession.js";
import { clearAuthState, useMongoDBAuthState } from "./baileys_auth.js";
import { bindStoreToSocket, getContactJidsFromCache } from "./contactsStore.js";
import {
  getRetryState,
  handleConnectionFailure,
  resetRetryState,
} from "./retry.js";
import { notifyConnectionRestored } from "./telegram.js";

const logger = createLogger("whatsapp");

// Global state
let sock = null;
let wss = null;
let connectionState = {
  status: "disconnected",
  qr: null,
  phoneNumber: null,
  name: null,
  lastConnected: null,
};

// Sync state for tracking data synchronization progress
let syncState = {
  isSyncing: false,
  progress: 0, // 0-100
  contactsCount: 0,
  chatsCount: 0,
  messagesCount: 0,
  isComplete: false,
};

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
  filePath,
  { mediaType, fileEncSha256B64 },
) {
  const conn = await sock.refreshMediaConn(false);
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
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          Origin: DEFAULT_ORIGIN,
        },
        body,
      });
      const text = await res.text();
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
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

  const res = await fetch(url);
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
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
async function sendViaSocket(jid, content, options = {}) {
  if (!isJidNewsletter(jid)) {
    return sock.sendMessage(jid, content, options);
  }

  const userJid = sock.user?.id;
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
        const res = await uploadNewsletterMedia(filePath, uploadOpts);
        mediaHandle = res.handle;
        return { mediaUrl: res.mediaUrl, directPath: res.directPath };
      },
      ...options,
    },
  );

  const mediatype = getMediaTypeAttr(fullMsg.message);

  await sock.sendNode({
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

/**
 * Get current connection state
 */
export function getConnectionState() {
  return {
    ...connectionState,
    retry: getRetryState(),
    sync: syncState,
  };
}

/**
 * Overwrite the in-memory connection state. Used by the API process in
 * split mode, where Baileys runs in the worker and the state is mirrored
 * here from Redis Pub/Sub events and the WaSession MongoDB doc.
 */
export function setConnectionState(partial = {}) {
  connectionState = { ...connectionState, ...partial };
}

/**
 * Overwrite the in-memory sync state (same purpose as setConnectionState).
 */
export function setSyncState(partial = {}) {
  syncState = { ...syncState, ...partial };
}

/**
 * Get channels from WhatsApp
 */
async function fetchChannelsFromWA(sock) {
  try {
    const result = await executeWMexQuery(
      {},
      "6388546374527196",
      "xwa2_newsletter_subscribed",
      sock.query,
      sock.generateMessageTag,
    );

    // Fetch metadata for each channel to get real subscriber count
    if (result && result.length > 0) {
      logger.info(
        `Fetched ${result.length} channels, enriching with metadata...`,
      );

      // Fetch metadata for each channel to get subscriber count
      const enrichedChannels = await Promise.all(
        result.map(async (channel) => {
          try {
            const metadata = await sock.newsletterMetadata("jid", channel.id);

            // Handle different response formats:
            // 1. Parsed format: { subscribers: number }
            // 2. Raw format: { thread_metadata: { subscribers_count: string } }
            let subscriberCount = 0;
            if (metadata?.subscribers) {
              subscriberCount = parseInt(metadata.subscribers, 10) || 0;
            } else if (metadata?.thread_metadata?.subscribers_count) {
              subscriberCount =
                parseInt(metadata.thread_metadata.subscribers_count, 10) || 0;
            }

            return {
              ...channel,
              subscriber_count: subscriberCount,
            };
          } catch (err) {
            logger.warn(
              { err, channelId: channel.id },
              "Failed to fetch channel metadata",
            );
            return channel;
          }
        }),
      );

      saveChannels(enrichedChannels);
      logger.info(
        `Fetched and saved ${result.length} channels with subscriber counts`,
      );
    }

    const channels = result.map((channel) => {
      return {
        id: channel.id,
        name: channel.thread_metadata.name.text,
        description: channel.thread_metadata.description.text,
        inviteLink: channel.thread_metadata.invite_link,
        verified: channel.thread_metadata.verification,
        picture: {
          preview: channel.thread_metadata.preview.direct_path,
          picture: channel.thread_metadata.picture?.direct_path,
        },
        role: channel.viewer_metadata.role,
      };
    });

    return channels;
  } catch (error) {
    logger.error({ err: error }, "Error fetching newsletters");
    return null;
  }
}

/**
 * Save channels
 */
/**
 * Save channels
 */
async function saveChannels(channels) {
  if (!channels || channels.length === 0) return;

  const results = [];
  for (const channel of channels) {
    try {
      const jid = channel.id || channel.jid;
      if (!jid) continue;

      const metadata = channel.thread_metadata || {};
      const viewerMeta = channel.viewer_metadata || {};

      const name = metadata.name?.text || "Unknown Channel";
      const role = viewerMeta.role || "MEMBER";
      const subscriberCount = channel.subscriber_count || 0;
      const isVerified = metadata.verification === "VERIFIED";
      const inviteCode = metadata.invite || null;
      const description = metadata.description?.text || null;
      const isMuted = viewerMeta.mute === "ON";
      const image = metadata.preview?.direct_path || null;

      const updateData = {
        name,
        role,
        isVerified,
        inviteCode,
        isMuted,
        lastUpdated: new Date(),
      };

      if (subscriberCount) updateData.subscriberCount = subscriberCount;
      if (image) updateData.image = image;
      if (description) updateData.description = description;

      results.push(
        WaChannel.findOneAndUpdate({ jid }, updateData, { upsert: true }),
      );
    } catch (error) {
      logger.error({ err: error }, `Failed to process channel ${channel.id}`);
    }
  }

  try {
    await Promise.all(results);
    logger.info(`Successfully updated ${channels.length} channels.`);
  } catch (err) {
    logger.error({ err }, "Failed to save channels to MongoDB");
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
  return connectionState.status === "connected" && sock;
}

/**
 * Broadcast message to all WebSocket clients
 */
function broadcast(event, data) {
  if (!wss) return;

  // Worker mode: route through Redis Pub/Sub adapter
  if (typeof wss.publish === "function") {
    wss.publish(event, data);
    return;
  }

  // Single-process mode: write to raw WS clients
  if (!wss.clients) return;
  const message = JSON.stringify({ event, data });
  wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      // WebSocket.OPEN
      client.send(message);
    }
  });
}

/**
 * Update session status in database
 */
/**
 * Update session status in database
 */
async function updateSessionInDb(status, phoneNumber = null, name = null) {
  try {
    const updateData = {
      status,
      lastUpdated: new Date(),
    };

    if (phoneNumber) updateData.phoneNumber = phoneNumber;
    if (name) updateData.name = name;

    await WaSession.findOneAndUpdate({ sessionId: "default" }, updateData, {
      upsert: true,
    });
  } catch (error) {
    logger.error({ err: error }, "Failed to update session in database");
  }
}

/**
 * Delete session files and reset connection
 */
export async function deleteSession() {
  // Guard against double-deletion
  if (connectionState.status === "logged_out") {
    logger.debug("Session already logged out, skipping delete");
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

  // Update state
  connectionState = {
    status: "logged_out",
    qr: null,
    phoneNumber: null,
    name: null,
    lastConnected: null,
  };

  // Reset sync state
  syncState = {
    isSyncing: false,
    progress: 0,
    contactsCount: 0,
    chatsCount: 0,
    messagesCount: 0,
    isComplete: false,
  };

  await updateSessionInDb("logged_out");
  broadcast("session", { status: "logged_out", sync: syncState });

  return true;
}

/**
 * Check if saved session is valid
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
    logger.error({ err: error }, "Error checking session validity");
    return false;
  }
}

/**
 * Initialize WhatsApp service (but don't start connection automatically)
 */
export async function initWhatsApp(websocketServer) {
  wss = websocketServer;

  // Check if we have existing valid session
  const hasValidSession = await isSessionValid();

  if (hasValidSession) {
    logger.info("Found valid saved session, auto-connecting...");
    // Auto-connect is NOT manual, so we don't set isManualStart
    isManualStart = false;
    return startConnection(false);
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
  // Track if this is a manual start from UI
  isManualStart = manual;
  logger.info("Starting WhatsApp connection...");

  // Get auth state
  const { state, saveCreds } = await useMongoDBAuthState();

  // Get latest Baileys version
  const { version, isLatest } = await fetchLatestBaileysVersion();
  logger.info(
    `Using Baileys version: ${version.join(".")}, isLatest: ${isLatest}`,
  );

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
  });

  // Bind contacts store to sock.ev to capture contacts from events
  bindStoreToSocket(sock.ev);
  logger.info("Contacts store bound to socket events");

  // Handle credentials update
  sock.ev.on("creds.update", saveCreds);

  // Handle connection updates
  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    // Handle QR code
    if (qr) {
      logger.info("QR code received");
      connectionState.status = "qr";
      connectionState.qr = qr;

      // Generate QR code as data URL
      try {
        const qrDataUrl = await QRCode.toDataURL(qr, {
          width: 300,
          margin: 2,
        });
        broadcast("qr", { qr: qrDataUrl, raw: qr });
      } catch (error) {
        logger.error({ err: error }, "Failed to generate QR code");
        broadcast("qr", { raw: qr });
      }

      await updateSessionInDb("awaiting_qr");
    }

    // Handle connection state
    if (connection === "close") {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      logger.warn(
        `Connection closed. Status code: ${statusCode}, Should reconnect: ${shouldReconnect}`,
      );

      connectionState.status = "disconnected";
      connectionState.qr = null;

      broadcast("session", {
        status: "disconnected",
        error: lastDisconnect?.error?.message,
      });

      await updateSessionInDb("disconnected");

      if (shouldReconnect) {
        // Only retry if connection was manually started from UI
        if (isManualStart) {
          // Handle retry logic for manual connections
          await handleConnectionFailure(
            lastDisconnect?.error,
            () => startConnection(true), // Keep manual flag on retry
            deleteSession,
          );
        } else {
          // Auto-connect failed, don't retry - wait for user action
          logger.info(
            "Auto-connect failed, waiting for user to manually start connection...",
          );
          connectionState.status = "disconnected";
          broadcast("session", {
            status: "disconnected",
            message: "Session invalid or expired. Please reconnect.",
          });
        }
      } else {
        // Session logged out
        await deleteSession();
      }
    } else if (connection === "connecting") {
      logger.info("Connecting to WhatsApp...");
      connectionState.status = "connecting";
      broadcast("session", { status: "connecting" });
      await updateSessionInDb("connecting");
    } else if (connection === "open") {
      logger.info("Connected to WhatsApp!");

      // Reset retry state on successful connection
      resetRetryState();

      // Start sync state - data is being synchronized
      syncState = {
        isSyncing: true,
        progress: 0,
        contactsCount: 0,
        chatsCount: 0,
        messagesCount: 0,
        isComplete: false,
      };

      // Get user info
      const user = sock.user;
      connectionState = {
        status: "connected",
        qr: null,
        phoneNumber: user?.id?.split(":")[0] || user?.id?.split("@")[0],
        name: user?.name || user?.verifiedName,
        lastConnected: new Date().toISOString(),
      };

      broadcast("session", {
        status: "connected",
        phoneNumber: connectionState.phoneNumber,
        name: connectionState.name,
        sync: syncState, // Include sync state
      });

      await updateSessionInDb(
        "connected",
        connectionState.phoneNumber,
        connectionState.name,
      );

      // Notify via Telegram if retry was in progress
      const retryState = getRetryState();
      if (retryState.attempts > 0) {
        await notifyConnectionRestored();
      }

      // Sync contacts and groups
      syncContactsAndGroups();
      await fetchChannelsFromWA(sock);
    }
  });

  // Handle messages (for logging)
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type === "notify") {
      for (const msg of messages) {
        if (!msg.key.fromMe) {
          logger.debug(`New message from ${msg.key.remoteJid}`);
        }
      }
    }
  });

  // Handle initial contacts set (first connection)
  sock.ev.on("contacts.set", ({ contacts }) => {
    logger.info(`Received initial contacts set: ${contacts.length} contacts`);

    // Filter only individual WhatsApp contacts (ending with s.whatsapp.net)
    const individualContacts = contacts.filter((c) =>
      (c.id || c.jid)?.endsWith("s.whatsapp.net"),
    );
    logger.info(
      `Storing ${individualContacts.length} individual contacts from initial set`,
    );
    updateContacts(individualContacts);
  });

  // Handle contacts update
  sock.ev.on("contacts.update", (contacts) => {
    // Filter only individual WhatsApp contacts (ending with s.whatsapp.net)
    const individualContacts = contacts.filter((c) =>
      (c.id || c.jid)?.endsWith("s.whatsapp.net"),
    );
    if (individualContacts.length > 0) {
      updateContacts(individualContacts);
    }
  });

  // Handle messaging history sync (captures contacts from chat history)
  sock.ev.on(
    "messaging-history.set",
    ({
      contacts,
      chats,
      messages,
      isLatest,
      progress,
      labels,
      labelAssociations,
    }) => {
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

      // If isLatest is true, sync is complete
      if (isLatest) {
        syncState.isSyncing = false;
        syncState.isComplete = true;
        syncState.progress = 100;
        logger.info(
          {
            totalContacts: syncState.contactsCount,
            totalChats: syncState.chatsCount,
            totalMessages: syncState.messagesCount,
          },
          "Sync complete!",
        );
      }

      // Broadcast sync progress to UI
      broadcast("sync", syncState);

      // Process contacts from history
      if (contacts && contacts.length > 0) {
        const individualContacts = contacts.filter((c) =>
          (c.id || c.jid)?.endsWith("s.whatsapp.net"),
        );
        if (individualContacts.length > 0) {
          logger.info(
            `Storing ${individualContacts.length} contacts from history sync`,
          );
          updateContacts(individualContacts);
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
        { upsert: true, new: true },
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

  // Handle groups update
  sock.ev.on("groups.update", (groups) => {
    updateGroups(groups);
  });

  // Handle group participants update
  sock.ev.on(
    "group-participants.update",
    async ({ id, participants, action }) => {
      logger.info(`Group ${id}: ${action} - ${participants.join(", ")}`);
      logEvent("group_participants_update", { id, participants, action });

      // Refresh group info
      try {
        const groupMetadata = await sock.groupMetadata(id);
        updateGroups([groupMetadata]);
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
    const groups = await sock.groupFetchAllParticipating();
    const groupList = Object.values(groups);
    logger.info(`Synced ${groupList.length} groups`);
    updateGroups(groupList);
  } catch (error) {
    logger.error({ err: error }, "Failed to sync contacts/groups");
  }
}

/**
 * Update contacts in database
 */
/**
 * Update contacts in database
 */
async function updateContacts(contacts) {
  if (!contacts || contacts.length === 0) return;

  const results = [];
  for (const contact of contacts) {
    try {
      const jid = contact.id || contact.jid;
      if (!jid) continue;

      results.push(
        WaContact.findOneAndUpdate(
          { jid },
          {
            lid: contact.lid || null,
            name: contact.name || contact.verifiedName || null,
            phoneNumber: contact.phoneNumber || jid.split("@")[0],
            notify: contact.notify || null,
            status: contact.status || null,
            imgUrl: contact.imgUrl || null,
            lastUpdated: new Date(),
          },
          { upsert: true },
        ),
      );
    } catch (error) {
      logger.error({ err: error }, `Failed to update contact ${contact.id}`);
    }
  }

  await Promise.all(results);
  logger.info(`Updated ${contacts.length} contacts in MongoDB`);
}

/**
 * Update groups in database
/**
 * Update groups in database
 */
async function updateGroups(groups) {
  if (!groups || groups.length === 0) return;

  const myJid = sock?.user?.id;
  const myNumber = myJid?.split(":")[0] || myJid?.split("@")[0];

  const results = [];
  for (const group of groups) {
    try {
      const jid = group.id;
      if (!jid) continue;

      const isAnnounce = group.announce || false;
      const isRestrict = group.restrict || false;

      // Check if user is admin in this group
      let userIsAdmin = false;
      if (group.participants && myNumber) {
        const me = group.participants.find((p) => {
          const pNumber = p.id?.split(":")[0] || p.id?.split("@")[0];
          return pNumber === myNumber;
        });
        if (me && (me.admin === "admin" || me.admin === "superadmin")) {
          userIsAdmin = true;
        }
      }

      // Can send = not announce-only OR user is admin
      const canSend = !isAnnounce || userIsAdmin;

      results.push(
        WaGroup.findOneAndUpdate(
          { jid },
          {
            name: group.name || group.subject || null,
            subject: group.subject || null,
            description: group.desc || group.description || null,
            owner: group.owner || group.ownerPn || null,
            creationTime: group.creation || null,
            participantsCount: group.participants?.length || 0,
            isAnnounce,
            isRestrict,
            userIsAdmin,
            canSend,
            lastUpdated: new Date(),
          },
          { upsert: true },
        ),
      );
    } catch (error) {
      logger.error({ err: error }, `Failed to update group ${group.id}`);
    }
  }
  await Promise.all(results);
  logger.info(`Updated ${groups.length} groups in MongoDB`);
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

  const document = fs.readFileSync(documentPath);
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
    document,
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
export function normalizeJid(jid) {
  if (!jid) return null;

  if (jid.includes("@")) {
    return jid;
  }

  if (jid.includes("+")) {
    return jid.replace("+", "");
  }

  return `${jid}@s.whatsapp.net`;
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
    const [result] = await sock.onWhatsApp(normalized.split("@")[0]);
    return result?.exists || false;
  } catch (error) {
    logger.error({ err: error }, `Failed to check if ${jid} is on WhatsApp`);
    return false;
  }
}

/**
 * Get all contacts from database
 */
export async function getContacts() {
  return WaContact.find({}).sort({ name: 1 }).lean();
}

/**
 * Get all groups from database
 */
export async function getGroups() {
  return WaGroup.find({}).sort({ name: 1 }).lean();
}

/**
 * Get all channels from database
 */
export async function getChannels() {
  return WaChannel.find({}).sort({ name: 1 }).lean();
}

/**
 * Refresh contacts and groups from WhatsApp
 */
export async function refreshData() {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  await syncContactsAndGroups();
  const [contacts, groups, channels] = await Promise.all([
    getContacts(),
    getGroups(),
    getChannels(),
  ]);
  return {
    contacts: contacts.length,
    groups: groups.length,
    channels: channels.length,
  };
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

    const result = await sock.sendMessage(jid, deletePayload, {
      statusJidList,
    });
    logger.info(`Status message deleted, id: ${messageKey.id}`);
    return result;
  }

  // Regular message deletion
  const result = await sock.sendMessage(jid, { delete: messageKey });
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
  sendImageMessage,
  sendVideoMessage,
  sendAudioMessage,
  sendMediaFromUrl,
  deleteMessage,
  normalizeJid,
  isOnWhatsApp,
  getContacts,
  getGroups,
  getChannels,
  refreshData,
};
