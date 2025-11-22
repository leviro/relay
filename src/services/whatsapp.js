/**
 * WhatsApp Service
 *
 * Core WhatsApp connection and messaging using Baileys v7
 */

import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  makeCacheableSignalKeyStore,
  isJidGroup,
  isJidBroadcast,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';

import { config } from '../lib/config.js';
import { createLogger } from '../lib/logger.js';
import { getDb } from '../database/index.js';
import {
  handleConnectionFailure,
  resetRetryState,
  getRetryState,
} from './retry.js';
import { notifyConnectionRestored } from './telegram.js';

const logger = createLogger('whatsapp');

// Global state
let sock = null;
let wss = null;
let connectionState = {
  status: 'disconnected',
  qr: null,
  phoneNumber: null,
  name: null,
  lastConnected: null,
};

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
 * Get WhatsApp socket instance
 */
export function getSocket() {
  return sock;
}

/**
 * Check if WhatsApp is connected
 */
export function isConnected() {
  return connectionState.status === 'connected' && sock;
}

/**
 * Broadcast message to all WebSocket clients
 */
function broadcast(event, data) {
  if (!wss) return;

  const message = JSON.stringify({ event, data });
  wss.clients.forEach(client => {
    if (client.readyState === 1) { // WebSocket.OPEN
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
    const existing = db.prepare('SELECT * FROM wa_sessions WHERE session_id = ?').get('default');

    if (existing) {
      db.prepare(`
        UPDATE wa_sessions
        SET status = ?, phone_number = COALESCE(?, phone_number), name = COALESCE(?, name), updated_at = CURRENT_TIMESTAMP
        WHERE session_id = ?
      `).run(status, phoneNumber, name, 'default');
    } else {
      db.prepare(`
        INSERT INTO wa_sessions (session_id, status, phone_number, name)
        VALUES (?, ?, ?, ?)
      `).run('default', status, phoneNumber, name);
    }
  } catch (error) {
    logger.error('Failed to update session in database:', error);
  }
}

/**
 * Delete session files and reset connection
 */
export async function deleteSession() {
  logger.info('Deleting session...');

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

  // Delete session folder
  if (fs.existsSync(config.sessionPath)) {
    fs.rmSync(config.sessionPath, { recursive: true, force: true });
    logger.info('Session files deleted');
  }

  // Update state
  connectionState = {
    status: 'logged_out',
    qr: null,
    phoneNumber: null,
    name: null,
    lastConnected: null,
  };

  updateSessionInDb('logged_out');
  broadcast('session', { status: 'logged_out' });

  return true;
}

/**
 * Initialize WhatsApp connection
 */
export async function initWhatsApp(websocketServer) {
  wss = websocketServer;
  return startConnection();
}

/**
 * Start or restart WhatsApp connection
 */
export async function startConnection() {
  logger.info('Starting WhatsApp connection...');

  // Ensure session directory exists
  if (!fs.existsSync(config.sessionPath)) {
    fs.mkdirSync(config.sessionPath, { recursive: true, mode: 0o700 });
  }

  // Get auth state
  const { state, saveCreds } = await useMultiFileAuthState(config.sessionPath);

  // Get latest Baileys version
  const { version, isLatest } = await fetchLatestBaileysVersion();
  logger.info(`Using Baileys version: ${version.join('.')}, isLatest: ${isLatest}`);

  // Create socket with v7 configuration
  sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' })),
    },
    printQRInTerminal: false,
    logger: pino({ level: 'silent' }),
    browser: ['WhatsApp Scheduler', 'Chrome', '120.0.0'],
    generateHighQualityLinkPreview: true,
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });

  // Handle credentials update
  sock.ev.on('creds.update', saveCreds);

  // Handle connection updates
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    // Handle QR code
    if (qr) {
      logger.info('QR code received');
      connectionState.status = 'qr';
      connectionState.qr = qr;

      // Generate QR code as data URL
      try {
        const qrDataUrl = await QRCode.toDataURL(qr, {
          width: 300,
          margin: 2,
        });
        broadcast('qr', { qr: qrDataUrl, raw: qr });
      } catch (error) {
        logger.error('Failed to generate QR code:', error);
        broadcast('qr', { raw: qr });
      }

      updateSessionInDb('awaiting_qr');
    }

    // Handle connection state
    if (connection === 'close') {
      const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      logger.info(`Connection closed. Status code: ${statusCode}, Should reconnect: ${shouldReconnect}`);

      connectionState.status = 'disconnected';
      connectionState.qr = null;

      broadcast('session', {
        status: 'disconnected',
        error: lastDisconnect?.error?.message,
      });

      updateSessionInDb('disconnected');

      if (shouldReconnect) {
        // Handle retry logic
        await handleConnectionFailure(
          lastDisconnect?.error,
          startConnection,
          deleteSession
        );
      } else {
        // Session logged out
        await deleteSession();
      }

    } else if (connection === 'connecting') {
      logger.info('Connecting to WhatsApp...');
      connectionState.status = 'connecting';
      broadcast('session', { status: 'connecting' });
      updateSessionInDb('connecting');

    } else if (connection === 'open') {
      logger.info('Connected to WhatsApp!');

      // Reset retry state on successful connection
      resetRetryState();

      // Get user info
      const user = sock.user;
      connectionState = {
        status: 'connected',
        qr: null,
        phoneNumber: user?.id?.split(':')[0] || user?.id?.split('@')[0],
        name: user?.name || user?.verifiedName,
        lastConnected: new Date().toISOString(),
      };

      broadcast('session', {
        status: 'connected',
        phoneNumber: connectionState.phoneNumber,
        name: connectionState.name,
      });

      updateSessionInDb('connected', connectionState.phoneNumber, connectionState.name);

      // Notify via Telegram if retry was in progress
      const retryState = getRetryState();
      if (retryState.attempts > 0) {
        await notifyConnectionRestored();
      }

      // Sync contacts and groups
      syncContactsAndGroups();
    }
  });

  // Handle messages (for logging)
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type === 'notify') {
      for (const msg of messages) {
        if (!msg.key.fromMe) {
          logger.debug(`New message from ${msg.key.remoteJid}`);
        }
      }
    }
  });

  // Handle contacts update
  sock.ev.on('contacts.update', (contacts) => {
    updateContacts(contacts);
  });

  // Handle groups update
  sock.ev.on('groups.update', (groups) => {
    updateGroups(groups);
  });

  // Handle group participants update
  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
    logger.info(`Group ${id}: ${action} - ${participants.join(', ')}`);
    logEvent('group_participants_update', { id, participants, action });

    // Refresh group info
    try {
      const groupMetadata = await sock.groupMetadata(id);
      updateGroups([groupMetadata]);
    } catch (error) {
      logger.error('Failed to refresh group metadata:', error);
    }
  });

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
    logger.error('Failed to sync contacts/groups:', error);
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
        contact.phoneNumber || jid.split('@')[0],
        contact.notify || null,
        contact.status || null,
        contact.imgUrl || null
      );
    } catch (error) {
      logger.error(`Failed to update contact ${contact.id}:`, error);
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
      const jid = group.id || group.jid;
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
      logger.error(`Failed to update group ${group.id}:`, error);
    }
  }

  logger.info(`Updated ${groups.length} groups`);
}

/**
 * Log event to database
 */
function logEvent(eventType, metadata, level = 'info') {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO logs (event_type, level, metadata)
      VALUES (?, ?, ?)
    `).run(eventType, level, JSON.stringify(metadata));
  } catch (error) {
    logger.error('Failed to log event:', error);
  }
}

/**
 * Send a text message
 */
export async function sendTextMessage(jid, text) {
  if (!isConnected()) {
    throw new Error('WhatsApp is not connected');
  }

  const result = await sock.sendMessage(jid, { text });
  logger.info(`Text message sent to ${jid}`);
  return result;
}

/**
 * Send an image message
 */
export async function sendImageMessage(jid, imagePath, caption = '') {
  if (!isConnected()) {
    throw new Error('WhatsApp is not connected');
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
export async function sendVideoMessage(jid, videoPath, caption = '') {
  if (!isConnected()) {
    throw new Error('WhatsApp is not connected');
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
 */
export async function sendAudioMessage(jid, audioPath) {
  if (!isConnected()) {
    throw new Error('WhatsApp is not connected');
  }

  const audio = fs.readFileSync(audioPath);
  const result = await sock.sendMessage(jid, {
    audio,
    mimetype: 'audio/mpeg',
  });
  logger.info(`Audio message sent to ${jid}`);
  return result;
}

/**
 * Send message from URL
 */
export async function sendMediaFromUrl(jid, type, url, caption = '') {
  if (!isConnected()) {
    throw new Error('WhatsApp is not connected');
  }

  let message;
  switch (type) {
    case 'image':
      message = { image: { url }, caption };
      break;
    case 'video':
      message = { video: { url }, caption };
      break;
    case 'audio':
      message = { audio: { url }, mimetype: 'audio/mpeg' };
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

  // Remove any existing suffix
  let normalized = jid.replace(/@s\.whatsapp\.net|@g\.us|@broadcast|@newsletter/g, '');

  // Remove any non-numeric characters for phone numbers (except for group IDs)
  if (!normalized.includes('-')) {
    normalized = normalized.replace(/\D/g, '');
  }

  // Determine suffix based on format
  if (normalized.includes('-')) {
    // Group JID format: timestamp-participant@g.us
    return `${normalized}@g.us`;
  } else if (normalized.length > 0) {
    // Individual chat
    return `${normalized}@s.whatsapp.net`;
  }

  return null;
}

/**
 * Check if JID exists on WhatsApp
 */
export async function isOnWhatsApp(jid) {
  if (!isConnected()) {
    throw new Error('WhatsApp is not connected');
  }

  const normalized = normalizeJid(jid);
  if (!normalized) return false;

  try {
    const [result] = await sock.onWhatsApp(normalized.split('@')[0]);
    return result?.exists || false;
  } catch (error) {
    logger.error(`Failed to check if ${jid} is on WhatsApp:`, error);
    return false;
  }
}

/**
 * Get all contacts from database
 */
export function getContacts() {
  const db = getDb();
  return db.prepare('SELECT * FROM contacts ORDER BY name ASC').all();
}

/**
 * Get all groups from database
 */
export function getGroups() {
  const db = getDb();
  return db.prepare('SELECT * FROM groups ORDER BY name ASC').all();
}

/**
 * Get all channels from database
 */
export function getChannels() {
  const db = getDb();
  return db.prepare('SELECT * FROM channels ORDER BY name ASC').all();
}

/**
 * Refresh contacts and groups from WhatsApp
 */
export async function refreshData() {
  if (!isConnected()) {
    throw new Error('WhatsApp is not connected');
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
