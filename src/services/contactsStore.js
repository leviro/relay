/**
 * Custom In-Memory Contacts Store
 *
 * A lightweight store for WhatsApp contacts that:
 * - Maintains an in-memory cache for fast access during status broadcasting
 * - Persists to database to avoid memory leaks on reconnection
 * - Only stores essential data (JID) to minimize memory usage
 * - Syncs with Baileys socket events
 */

import { createLogger } from "../lib/logger.js";
import { WaContact } from "../models/WaContact.js";

const logger = createLogger("contacts-store");

// In-memory cache of contact JIDs (Set for O(1) lookup and deduplication)
let contactsCache = new Set();

// Flag to track if cache is loaded from DB
let cacheLoaded = false;

/**
 * Load contacts from database into memory cache
 * Called once on connection to hydrate the cache
 */
export async function loadContactsFromDb(isActive = () => true) {
  if (cacheLoaded) return;

  try {
    const contacts = await WaContact.find({
      jid: { $regex: "@s.whatsapp.net$" },
    })
      .sort({ jid: 1 })
      .lean();

    if (!isActive()) return;

    contactsCache = new Set(contacts.map((c) => c.jid));
    cacheLoaded = true;

    logger.info(`Loaded ${contactsCache.size} contacts into memory cache`);
  } catch (error) {
    logger.error({ err: error }, "Failed to load contacts from database");
  }
}

/**
 * Add contacts to the in-memory cache
 * @param {Array} contacts - Array of contact objects with jid/id property
 */
export function addContactsToCache(contacts) {
  if (!contacts || contacts.length === 0) return;

  let addedCount = 0;
  for (const contact of contacts) {
    const jid = contact.jid || contact.id;
    // Only add individual WhatsApp contacts
    if (jid?.endsWith("@s.whatsapp.net") && !jid.startsWith("0")) {
      if (!contactsCache.has(jid)) {
        contactsCache.add(jid);
        addedCount++;
      }
    }
  }

  if (addedCount > 0) {
    logger.debug(
      `Added ${addedCount} new contacts to cache (total: ${contactsCache.size})`,
    );
  }
}

/**
 * Get all contact JIDs from cache for status broadcasting
 * @returns {string[]} Array of contact JIDs
 */
export function getContactJidsFromCache() {
  return Array.from(contactsCache);
}

/**
 * Get the count of contacts in cache
 * @returns {number} Number of contacts in cache
 */
export function getContactsCacheSize() {
  return contactsCache.size;
}

/**
 * Clear the in-memory cache (for testing or cleanup)
 */
export function clearContactsCache() {
  contactsCache.clear();
  cacheLoaded = false;
  logger.info("Contacts cache cleared");
}

/**
 * Bind store to socket events to capture contacts
 * This should be called after creating the WhatsApp socket
 * @param {Object} ev - Baileys socket event emitter (sock.ev)
 * @param {Object} options
 * @param {Function} options.isActive - Reject late events from a retired socket
 */
export function bindStoreToSocket(ev, { isActive = () => true } = {}) {
  // Load existing contacts from database first
  loadContactsFromDb(isActive).catch(() => {});

  // Listen for initial contacts set (first connection)
  ev.on("contacts.set", ({ contacts }) => {
    if (!isActive()) return;
    logger.info(`contacts.set: Received ${contacts.length} contacts`);
    addContactsToCache(contacts);
  });

  // Listen for contacts update
  ev.on("contacts.update", (contacts) => {
    if (!isActive()) return;
    addContactsToCache(contacts);
  });

  // Listen for messaging history sync (captures contacts from chat history)
  ev.on("messaging-history.set", ({ contacts }) => {
    if (!isActive()) return;
    if (contacts && contacts.length > 0) {
      logger.info(`messaging-history.set: Adding ${contacts.length} contacts`);
      addContactsToCache(contacts);
    }
  });

  logger.info("Contacts store bound to socket events");
}

export default {
  loadContactsFromDb,
  addContactsToCache,
  getContactJidsFromCache,
  getContactsCacheSize,
  clearContactsCache,
  bindStoreToSocket,
};
