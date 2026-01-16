/**
 * WhatsApp Service
 *
 * Core WhatsApp connection and messaging using Baileys v7
 */

import makeWASocket, {
  fetchLatestBaileysVersion,
  DisconnectReason,
  makeCacheableSignalKeyStore,
  isJidGroup,
  isJidBroadcast,
} from "@whiskeysockets/baileys";
import { executeWMexQuery } from "@whiskeysockets/baileys/lib/Socket/mex.js";
import pino from "pino";
import fs from "fs";
import path from "path";
import QRCode from "qrcode";

import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { getDb } from "../database/index.js";
import { useSQLiteAuthState } from "./baileys_auth.js";
import {
  handleConnectionFailure,
  resetRetryState,
  getRetryState,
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
// Flag to track if connection was manually started from UI
let isManualStart = false;

/**
 * Get current connection state
 */
export function getConnectionState() {
  return {
    ...connectionState,
    retry: getRetryState(),
  };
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
      sock.generateMessageTag
    );

    // Save raw result to database
    if (result && result.length > 0) {
      saveChannels(result);
      logger.info(`Fetched and saved ${result.length} channels`);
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
async function saveChannels(channels) {
  const db = getDb();

  const stmt = db.prepare(`
    INSERT INTO channels_list (
      jid, name, role, subscriber_count, is_verified, invite_code, image, description, is_muted, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(jid) DO UPDATE SET
      name = excluded.name,
      role = excluded.role,
      subscriber_count = COALESCE(excluded.subscriber_count, subscriber_count), 
      is_verified = excluded.is_verified,
      invite_code = excluded.invite_code,
      image = COALESCE(excluded.image, image),
      description = COALESCE(excluded.description, description),
      is_muted = excluded.is_muted
  `);

  const insertMany = db.transaction((items) => {
    for (const channel of items) {
      try {
        const jid = channel.id || channel.jid;
        if (!jid) continue;

        const metadata = channel.thread_metadata || {};
        const viewerMeta = channel.viewer_metadata || {};

        const name = metadata.name?.text || "Unknown Channel";
        const role = viewerMeta.role || "MEMBER";
        const subscriberCount = channel.subscriber_count || 0;
        const isVerified = metadata.verification === "VERIFIED" ? 1 : 0;
        const inviteCode = metadata.invite || null;
        const description = metadata.description?.text || null;
        const isMuted = viewerMeta.mute === "ON" ? 1 : 0;

        // Get preview image URL
        const image = metadata.preview?.direct_path || null;

        stmt.run(
          jid,
          name,
          role,
          subscriberCount,
          isVerified,
          inviteCode,
          image,
          description,
          isMuted
        );
      } catch (error) {
        logger.error({ err: error }, `Failed to update channel ${channel.id}`);
      }
    }
  });

  try {
    insertMany(channels);
    logger.info(`Successfully updated ${channels.length} channels.`);
  } catch (err) {
    logger.error({ err: err }, "Transaction failed");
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
function updateSessionInDb(status, phoneNumber = null, name = null) {
  try {
    const db = getDb();
    const existing = db
      .prepare("SELECT * FROM wa_sessions WHERE session_id = ?")
      .get("default");

    if (existing) {
      db.prepare(
        `
        UPDATE wa_sessions
        SET status = ?, phone_number = COALESCE(?, phone_number), name = COALESCE(?, name), updated_at = CURRENT_TIMESTAMP
        WHERE session_id = ?
      `
      ).run(status, phoneNumber, name, "default");
    } else {
      db.prepare(
        `
        INSERT INTO wa_sessions (session_id, status, phone_number, name)
        VALUES (?, ?, ?, ?)
      `
      ).run("default", status, phoneNumber, name);
    }
  } catch (error) {
    logger.error({ err: error }, "Failed to update session in database");
  }
}

/**
 * Delete session files and reset connection
 */
export async function deleteSession() {
  logger.info("Deleting session...");

  // Close existing connection
  if (sock) {
    try {
      await sock.logout();
    } catch (error) {
      // Ignore logout errors
    }
    sock.end();
    sock = null;
  }

  // Delete session from database
  try {
    const db = getDb();
    db.prepare("DELETE FROM baileys_auth").run();
    logger.info("Session data deleted from database");
  } catch (error) {
    logger.error({ err: error }, "Failed to delete session data");
  }

  // Update state
  connectionState = {
    status: "logged_out",
    qr: null,
    phoneNumber: null,
    name: null,
    lastConnected: null,
  };

  updateSessionInDb("logged_out");
  broadcast("session", { status: "logged_out" });

  return true;
}

/**
 * Check if saved session is valid
 */
async function isSessionValid() {
  try {
    const { state } = await useSQLiteAuthState(getDb());
    // me.id is the ONLY reliable indicator - it's set after a real successful connection
    // signedIdentityKey is created by initAuthCreds() even for new databases
    // registered flag doesn't persist correctly
    const hasUserInfo = !!state.creds?.me?.id;

    logger.debug(
      `Session check: hasUserInfo=${hasUserInfo}, me.id=${
        state.creds?.me?.id || "none"
      }`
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
    "No valid session found, waiting for user to start connection from UI..."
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
  const { state, saveCreds } = await useSQLiteAuthState(getDb());

  // Get latest Baileys version
  const { version, isLatest } = await fetchLatestBaileysVersion();
  logger.info(
    `Using Baileys version: ${version.join(".")}, isLatest: ${isLatest}`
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
    generateHighQualityLinkPreview: true,
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });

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

      updateSessionInDb("awaiting_qr");
    }

    // Handle connection state
    if (connection === "close") {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      logger.warn(
        `Connection closed. Status code: ${statusCode}, Should reconnect: ${shouldReconnect}`
      );

      connectionState.status = "disconnected";
      connectionState.qr = null;

      broadcast("session", {
        status: "disconnected",
        error: lastDisconnect?.error?.message,
      });

      updateSessionInDb("disconnected");

      if (shouldReconnect) {
        // Only retry if connection was manually started from UI
        if (isManualStart) {
          // Handle retry logic for manual connections
          await handleConnectionFailure(
            lastDisconnect?.error,
            () => startConnection(true), // Keep manual flag on retry
            deleteSession
          );
        } else {
          // Auto-connect failed, don't retry - wait for user action
          logger.info(
            "Auto-connect failed, waiting for user to manually start connection..."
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
      updateSessionInDb("connecting");
    } else if (connection === "open") {
      logger.info("Connected to WhatsApp!");

      // Reset retry state on successful connection
      resetRetryState();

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
      });

      updateSessionInDb(
        "connected",
        connectionState.phoneNumber,
        connectionState.name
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
      (c.id || c.jid)?.endsWith("s.whatsapp.net")
    );
    logger.info(
      `Storing ${individualContacts.length} individual contacts from initial set`
    );
    updateContacts(individualContacts);
  });

  // Handle contacts update
  sock.ev.on("contacts.update", (contacts) => {
    // Filter only individual WhatsApp contacts (ending with s.whatsapp.net)
    const individualContacts = contacts.filter((c) =>
      (c.id || c.jid)?.endsWith("s.whatsapp.net")
    );
    if (individualContacts.length > 0) {
      updateContacts(individualContacts);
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
    }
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
function updateContacts(contacts) {
  if (!contacts || contacts.length === 0) return;

  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO contacts (jid, lid, name, phone_number, notify, status, img_url)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(jid) DO UPDATE SET
      lid = COALESCE(excluded.lid, lid),
      name = COALESCE(excluded.name, name),
      phone_number = COALESCE(excluded.phone_number, phone_number),
      notify = COALESCE(excluded.notify, notify),
      status = COALESCE(excluded.status, status),
      img_url = COALESCE(excluded.img_url, img_url),
      last_updated = CURRENT_TIMESTAMP
  `);

  for (const contact of contacts) {
    try {
      const jid = contact.id || contact.jid;
      if (!jid) continue;

      stmt.run(
        jid,
        contact.lid || null,
        contact.name || contact.verifiedName || null,
        contact.phoneNumber || jid.split("@")[0],
        contact.notify || null,
        contact.status || null,
        contact.imgUrl || null
      );
    } catch (error) {
      logger.error({ err: error }, `Failed to update contact ${contact.id}`);
    }
  }

  logger.info(`Updated ${contacts.length} contacts`);
}

/**
 * Update groups in database
 */
function updateGroups(groups) {
  if (!groups || groups.length === 0) return;

  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO groups (jid, name, subject, description, owner, creation_time, participants_count, is_announce, is_restrict)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(jid) DO UPDATE SET
      name = COALESCE(excluded.name, name),
      subject = COALESCE(excluded.subject, subject),
      description = COALESCE(excluded.description, description),
      owner = COALESCE(excluded.owner, owner),
      participants_count = COALESCE(excluded.participants_count, participants_count),
      is_announce = COALESCE(excluded.is_announce, is_announce),
      is_restrict = COALESCE(excluded.is_restrict, is_restrict),
      last_updated = CURRENT_TIMESTAMP
  `);

  for (const group of groups) {
    try {
      const jid = group.id;
      if (!jid) continue;

      stmt.run(
        jid,
        group.name || group.subject || null,
        group.subject || null,
        group.desc || group.description || null,
        group.owner || group.ownerPn || null,
        group.creation || null,
        group.participants?.length || 0,
        group.announce ? 1 : 0,
        group.restrict ? 1 : 0
      );
    } catch (error) {
      logger.error({ err: error }, `Failed to update group ${group.id}`);
    }
  }

  logger.info(`Updated ${groups.length} groups`);
}

/**
 * Log event to database
 */
function logEvent(eventType, metadata, level = "info") {
  try {
    const db = getDb();
    db.prepare(
      `
      INSERT INTO logs (event_type, level, metadata)
      VALUES (?, ?, ?)
    `
    ).run(eventType, level, JSON.stringify(metadata));
  } catch (error) {
    logger.error({ err: error }, "Failed to log event");
  }
}

/**
 * Send a text message
 */
export async function sendTextMessage(jid, text) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  const result = await sock.sendMessage(jid, { text });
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

  const image = fs.readFileSync(imagePath);
  const result = await sock.sendMessage(jid, {
    image,
    caption,
  });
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

  const video = fs.readFileSync(videoPath);
  const result = await sock.sendMessage(jid, {
    video,
    caption,
  });
  logger.info(`Video message sent to ${jid}`);
  return result;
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

  logger.info(`Preparing audio message from ${audioPath} (ptt: ${ptt})`);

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
  const seconds = Math.ceil(rawDuration) || 1; // Ensure integer, minimum 1
  logger.info(`Audio duration: ${seconds} seconds`);

  // Mimetype for Opus audio
  const mimetype = "audio/ogg; codecs=opus";

  logger.info(
    `Sending audio with mimetype: ${mimetype}, duration: ${seconds}s, ptt: ${ptt}`
  );

  // Build message options with URL (more reliable than buffer)
  const messageOptions = {
    audio: { url: convertedPath }, // Use URL for reliability
    mimetype,
    ptt: !!ptt, // Voice note mode
    seconds, // Duration - must be integer
  };

  const result = await sock.sendMessage(jid, messageOptions);
  logger.info(
    `Audio message sent to ${jid} (mimetype: ${mimetype}, ptt: ${ptt}, seconds: ${seconds})`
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

  const result = await sock.sendMessage(jid, message);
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

  return jid + "@s.whatsapp.net";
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
export function getContacts() {
  const db = getDb();
  return db.prepare("SELECT * FROM contacts ORDER BY name ASC").all();
}

/**
 * Get all groups from database
 */
export function getGroups() {
  const db = getDb();
  return db.prepare("SELECT * FROM groups ORDER BY name ASC").all();
}

/**
 * Get all channels from database
 */
export function getChannels() {
  const db = getDb();
  return db.prepare("SELECT * FROM channels_list ORDER BY name ASC").all();
}

/**
 * Refresh contacts and groups from WhatsApp
 */
export async function refreshData() {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  await syncContactsAndGroups();
  return {
    contacts: getContacts().length,
    groups: getGroups().length,
    channels: getChannels().length,
  };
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
  normalizeJid,
  isOnWhatsApp,
  getContacts,
  getGroups,
  getChannels,
  refreshData,
};
