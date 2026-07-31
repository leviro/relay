/**
 * Session Controller
 *
 * Handles WhatsApp session management HTTP requests
 */

import { redisConnection } from "../config/redis.js";
import { COMMANDS } from "../events/channels.js";
import { createLogger } from "../lib/logger.js";
import { sendError, sendSuccess } from "../lib/responseHelpers.js";
import {
  deleteSession,
  getChannels,
  getConnectionState,
  getContacts,
  getGroups,
  refreshData,
  startConnection,
} from "../services/whatsapp.js";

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
export function getStatus(_req, res) {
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
export async function connect(_req, res) {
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
export async function logout(_req, res) {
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
export async function refresh(_req, res) {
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
export async function getSessionContacts(_req, res) {
  try {
    const contacts = await getContacts();
    return sendSuccess(res, contacts);
  } catch (error) {
    logger.error({ err: error }, "Get contacts error");
    return sendError(res, error, 500);
  }
}

/**
 * GET /session/groups - Get all groups
 */
export async function getSessionGroups(_req, res) {
  try {
    const groups = await getGroups();
    return sendSuccess(res, groups);
  } catch (error) {
    logger.error({ err: error }, "Get groups error");
    return sendError(res, error, 500);
  }
}

/**
 * GET /session/channels - Get all channels
 */
export async function getSessionChannels(_req, res) {
  try {
    const channels = await getChannels();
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
