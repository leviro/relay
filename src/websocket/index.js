/**
 * WebSocket Server
 *
 * Real-time communication for QR code display and session status
 */

import { parse as parseUrl } from "node:url";
import { parse as parseCookie } from "cookie";
import QRCode from "qrcode";
import { WebSocketServer } from "ws";
import { createLogger } from "../lib/logger.js";
import { verifyToken } from "../services/auth.js";
import contactsService from "../services/contacts.js";
import { getConnectionState } from "../services/whatsapp.js";

const logger = createLogger("websocket");

let wss = null;

/**
 * Verify WebSocket authentication
 * @param {http.IncomingMessage} req - HTTP request
 * @returns {Object|null} - Decoded user or null if not authenticated
 */
function verifyWebSocketAuth(req) {
  // Try to get token from cookie
  let token = null;

  if (req.headers.cookie) {
    const cookies = parseCookie(req.headers.cookie);
    token = cookies.auth_token;
  }

  // If no cookie, try query parameter (for clients that can't send cookies)
  if (!token && req.url) {
    const { query } = parseUrl(req.url, true);
    token = query.token;
  }

  if (!token) {
    return null;
  }

  const decoded = verifyToken(token);
  return decoded;
}

/**
 * Initialize WebSocket server
 * @param {http.Server} server - HTTP server instance
 * @returns {WebSocketServer} - WebSocket server instance
 */
export function initWebSocket(server) {
  wss = new WebSocketServer({
    server,
    path: "/ws",
    verifyClient: (info, callback) => {
      // Verify authentication before accepting connection
      const user = verifyWebSocketAuth(info.req);

      if (!user) {
        logger.warn(
          `WebSocket connection rejected: Unauthorized from ${info.req.socket.remoteAddress}`,
        );
        callback(false, 401, "Unauthorized");
        return;
      }

      // Store user info in request for later use
      info.req.user = user;
      callback(true);
    },
  });

  wss.on("connection", async (ws, req) => {
    const clientIp = req.socket.remoteAddress;
    const user = req.user;

    logger.info(
      `WebSocket client connected from ${clientIp} (user: ${user.username})`,
    );

    // Send current state immediately
    const state = getConnectionState();

    // If status is "qr" and we have a raw QR string, generate data URL
    if (state.status === "qr" && state.qr && !state.qr.startsWith("data:")) {
      try {
        const qrDataUrl = await QRCode.toDataURL(state.qr, {
          width: 300,
          margin: 2,
        });
        ws.send(
          JSON.stringify({
            event: "init",
            data: { ...state, qr: qrDataUrl },
          }),
        );
      } catch (error) {
        logger.error({ err: error }, "Failed to generate QR code for init");
        ws.send(
          JSON.stringify({
            event: "init",
            data: state,
          }),
        );
      }
    } else {
      ws.send(
        JSON.stringify({
          event: "init",
          data: state,
        }),
      );
    }

    // Handle incoming messages
    ws.on("message", (data) => {
      try {
        const message = JSON.parse(data.toString());
        handleMessage(ws, message);
      } catch (error) {
        logger.error({ err: error }, "Invalid WebSocket message");
        ws.send(
          JSON.stringify({
            event: "error",
            data: { message: "Invalid message format" },
          }),
        );
      }
    });

    // Handle disconnection
    ws.on("close", () => {
      logger.info(
        `WebSocket client disconnected from ${clientIp} (user: ${user.username})`,
      );
    });

    // Handle errors
    ws.on("error", (error) => {
      logger.error({ err: error }, "WebSocket error");
    });

    // Heartbeat to keep connection alive
    ws.isAlive = true;
    ws.on("pong", () => {
      ws.isAlive = true;
    });
  });

  // Heartbeat interval to detect dead connections
  const heartbeatInterval = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);

  wss.on("close", () => {
    clearInterval(heartbeatInterval);
  });

  logger.info("WebSocket server initialized on /ws with authentication");
  return wss;
}

/**
 * Handle incoming WebSocket messages
 */
async function handleMessage(ws, message) {
  const { event, data } = message;

  switch (event) {
    case "ping":
      ws.send(
        JSON.stringify({ event: "pong", data: { timestamp: Date.now() } }),
      );
      break;

    case "get_status": {
      const state = getConnectionState();
      ws.send(JSON.stringify({ event: "status", data: state }));
      break;
    }

    case "validate_contacts":
      await handleValidateContacts(ws, data);
      break;

    default:
      logger.debug(`Unknown WebSocket event: ${event}`);
  }
}

/**
 * Handle contact validation request
 * Validates contacts and broadcasts progress to the requesting client
 */
async function handleValidateContacts(ws, data) {
  const { contactIds } = data || {};

  if (!contactIds || !Array.isArray(contactIds) || contactIds.length === 0) {
    ws.send(
      JSON.stringify({
        event: "validation_error",
        data: { message: "No contact IDs provided" },
      }),
    );
    return;
  }

  const total = contactIds.length;
  ws.send(JSON.stringify({ event: "validation_started", data: { total } }));

  let onWhatsApp = 0;
  let notOnWhatsApp = 0;
  let invalidNumbers = 0;

  for (let i = 0; i < contactIds.length; i++) {
    const id = contactIds[i];
    try {
      const result = await contactsService.validateContact(id);
      const validated = result.invalid ? 3 : result.exists ? 1 : 2;

      if (result.invalid) invalidNumbers++;
      else if (result.exists) onWhatsApp++;
      else notOnWhatsApp++;

      // Send update to requesting client and broadcast to all
      const validationResult = {
        id,
        validated,
        exists: result.exists,
        invalid: result.invalid || false,
      };
      ws.send(
        JSON.stringify({ event: "contact_validated", data: validationResult }),
      );
      broadcast("contact_validated", validationResult);
    } catch (e) {
      logger.error(`Failed to validate contact ${id}:`, e);
    }

    // Send progress
    ws.send(
      JSON.stringify({
        event: "validation_progress",
        data: { current: i + 1, total },
      }),
    );

    // Rate limit
    await new Promise((r) => setTimeout(r, 500));
  }

  const summary = { onWhatsApp, notOnWhatsApp, invalidNumbers, total };
  ws.send(JSON.stringify({ event: "validation_complete", data: summary }));
}

/**
 * Broadcast message to all connected clients
 */
export function broadcast(event, data) {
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
 * Get WebSocket server instance
 */
export function getWebSocketServer() {
  return wss;
}

/**
 * Get number of connected clients
 */
export function getClientCount() {
  return wss ? wss.clients.size : 0;
}

export default {
  initWebSocket,
  broadcast,
  getWebSocketServer,
  getClientCount,
};
