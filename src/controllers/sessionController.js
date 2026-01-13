/**
 * Session Controller
 *
 * Handles WhatsApp session management HTTP requests
 */

import {
  getConnectionState,
  startConnection,
  deleteSession,
  refreshData,
  getContacts,
  getGroups,
  getChannels,
} from "../services/whatsapp.js";
import { sendSuccess, sendError } from "../lib/responseHelpers.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("session-controller");

/**
 * GET /session/status - Get current session status
 */
export function getStatus(req, res) {
  try {
    const state = getConnectionState();
    return sendSuccess(res, state);
  } catch (error) {
    logger.error("Get session status error:", error);
    return sendError(res, error, 500);
  }
}

/**
 * POST /session/connect - Start/reconnect session
 */
export async function connect(req, res) {
  try {
    logger.info("Manual connection request from admin");
    await startConnection();
    return sendSuccess(res, null, "Connection initiated. Watch for QR code.");
  } catch (error) {
    logger.error("Connect error:", error);
    return sendError(res, error, 500);
  }
}

/**
 * POST /session/logout - Logout and delete session
 */
export async function logout(req, res) {
  try {
    logger.info("Logout request from admin");
    await deleteSession();
    return sendSuccess(res, null, "Session logged out and deleted.");
  } catch (error) {
    logger.error("Logout error:", error);
    return sendError(res, error, 500);
  }
}

/**
 * POST /session/refresh - Refresh contacts and groups
 */
export async function refresh(req, res) {
  try {
    const counts = await refreshData();
    return sendSuccess(res, counts, "Data refreshed successfully");
  } catch (error) {
    logger.error("Refresh error:", error);
    return sendError(res, error, 500);
  }
}

/**
 * GET /session/contacts - Get all contacts
 */
export function getSessionContacts(req, res) {
  try {
    const contacts = getContacts();
    return sendSuccess(res, contacts);
  } catch (error) {
    logger.error("Get contacts error:", error);
    return sendError(res, error, 500);
  }
}

/**
 * GET /session/groups - Get all groups
 */
export function getSessionGroups(req, res) {
  try {
    const groups = getGroups();
    return sendSuccess(res, groups);
  } catch (error) {
    logger.error("Get groups error:", error);
    return sendError(res, error, 500);
  }
}

/**
 * GET /session/channels - Get all channels
 */
export function getSessionChannels(req, res) {
  try {
    const channels = getChannels();
    return sendSuccess(res, channels);
  } catch (error) {
    logger.error("Get channels error:", error);
    return sendError(res, error, 500);
  }
}

export default {
  getStatus,
  connect,
  logout,
  refresh,
  getSessionContacts,
  getSessionGroups,
  getSessionChannels,
};
