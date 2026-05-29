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
import { redisConnection } from "../config/redis.js";
import { COMMANDS } from "../events/channels.js";

const logger = createLogger("session-controller");

const isSplitMode = process.env.WORKER_MODE === "separate";

/**
 * In split-process mode the worker owns Baileys, so the API publishes a
 * command to Redis instead of running the action locally.
 */
async function dispatchOrRun(commandChannel, localAction) {
  if (isSplitMode) {
    await redisConnection.publish(commandChannel, "{}");
    return;
  }
  await localAction();
}

/**
 * GET /session/status - Get current session status
 */
export function getStatus(req, res) {
  try {
    const state = getConnectionState();
    return sendSuccess(res, state);
  } catch (error) {
    logger.error({ err: error }, "Get session status error");
    return sendError(res, error, 500);
  }
}

/**
 * POST /session/connect - Start/reconnect session
 */
export async function connect(req, res) {
  try {
    logger.info("Manual connection request from admin");
    await dispatchOrRun(COMMANDS.CONNECT, () => startConnection());
    return sendSuccess(res, null, "Connection initiated. Watch for QR code.");
  } catch (error) {
    logger.error({ err: error }, "Connect error");
    return sendError(res, error, 500);
  }
}

/**
 * POST /session/logout - Logout and delete session
 */
export async function logout(req, res) {
  try {
    logger.info("Logout request from admin");
    await dispatchOrRun(COMMANDS.LOGOUT, () => deleteSession());
    return sendSuccess(res, null, "Session logged out and deleted.");
  } catch (error) {
    logger.error({ err: error }, "Logout error");
    return sendError(res, error, 500);
  }
}

/**
 * POST /session/refresh - Refresh contacts and groups
 */
export async function refresh(req, res) {
  try {
    if (isSplitMode) {
      await redisConnection.publish(COMMANDS.REFRESH, "{}");
      return sendSuccess(res, null, "Refresh requested");
    }
    const counts = await refreshData();
    return sendSuccess(res, counts, "Data refreshed successfully");
  } catch (error) {
    logger.error({ err: error }, "Refresh error");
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
    logger.error({ err: error }, "Get contacts error");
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
    logger.error({ err: error }, "Get groups error");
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
    logger.error({ err: error }, "Get channels error");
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
