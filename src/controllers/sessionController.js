/**
 * Session Controller
 *
 * Handles WhatsApp session management HTTP requests
 */

import { COMMANDS } from "../events/channels.js";
import { createLogger } from "../lib/logger.js";
import { sendError, sendSuccess } from "../lib/responseHelpers.js";
import { addWorkerCommand } from "../queues/commandQueue.js";
import { getConnectionState } from "../services/sessionState.js";
import {
  getChannels,
  getContacts,
  getGroups,
} from "../services/waDirectory.js";

const logger = createLogger("session-controller");

/**
 * The worker owns Baileys, so the API records a durable command instead of
 * opening a second WhatsApp connection in the HTTP process.
 */
async function dispatch(command) {
  await addWorkerCommand(command);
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
    await dispatch(COMMANDS.CONNECT);
    return sendSuccess(res, null, "Connection initiated. Watch for QR code.");
  } catch (error) {
    logger.error({ err: error }, "Connect error");
    return sendError(res, error, 500);
  }
}

/**
 * POST /session/reconnect - Drop the socket and open a new one.
 *
 * Keeps the pairing, so there is no QR scan afterwards. This is what applies a
 * changed connection setting — a new proxy — to a session that is already up,
 * since `connect` is a no-op while connected.
 */
export async function reconnect(_req, res) {
  try {
    logger.info("Reconnect request from admin");
    await dispatch(COMMANDS.RECONNECT);
    return sendSuccess(res, null, "Reconnecting.");
  } catch (error) {
    logger.error({ err: error }, "Reconnect error");
    return sendError(res, error, 500);
  }
}

/**
 * POST /session/logout - Logout and delete session
 */
export async function logout(_req, res) {
  try {
    logger.info("Logout request from admin");
    await dispatch(COMMANDS.LOGOUT);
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
    await dispatch(COMMANDS.REFRESH);
    return sendSuccess(res, null, "Refresh requested");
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
  reconnect,
  logout,
  refresh,
  getSessionContacts,
  getSessionGroups,
  getSessionChannels,
};
