/**
 * WebSocket Server
 *
 * Real-time communication for QR code display and session status
 */

import { WebSocketServer } from 'ws';
import { createLogger } from '../lib/logger.js';
import { getConnectionState } from '../services/whatsapp.js';

const logger = createLogger('websocket');

let wss = null;

/**
 * Initialize WebSocket server
 * @param {http.Server} server - HTTP server instance
 * @returns {WebSocketServer} - WebSocket server instance
 */
export function initWebSocket(server) {
  wss = new WebSocketServer({
    server,
    path: '/ws',
  });

  wss.on('connection', (ws, req) => {
    const clientIp = req.socket.remoteAddress;
    logger.info(`WebSocket client connected from ${clientIp}`);

    // Send current state immediately
    const state = getConnectionState();
    ws.send(JSON.stringify({
      event: 'init',
      data: state,
    }));

    // Handle incoming messages
    ws.on('message', (data) => {
      try {
        const message = JSON.parse(data.toString());
        handleMessage(ws, message);
      } catch (error) {
        logger.error('Invalid WebSocket message:', error);
        ws.send(JSON.stringify({
          event: 'error',
          data: { message: 'Invalid message format' },
        }));
      }
    });

    // Handle disconnection
    ws.on('close', () => {
      logger.info(`WebSocket client disconnected from ${clientIp}`);
    });

    // Handle errors
    ws.on('error', (error) => {
      logger.error('WebSocket error:', error);
    });

    // Heartbeat to keep connection alive
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
  });

  // Heartbeat interval to detect dead connections
  const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (ws.isAlive === false) {
        return ws.terminate();
      }
      ws.isAlive = false;
      ws.ping();
    });
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  logger.info('WebSocket server initialized on /ws');
  return wss;
}

/**
 * Handle incoming WebSocket messages
 */
function handleMessage(ws, message) {
  const { event, data } = message;

  switch (event) {
    case 'ping':
      ws.send(JSON.stringify({ event: 'pong', data: { timestamp: Date.now() } }));
      break;

    case 'get_status':
      const state = getConnectionState();
      ws.send(JSON.stringify({ event: 'status', data: state }));
      break;

    default:
      logger.debug(`Unknown WebSocket event: ${event}`);
  }
}

/**
 * Broadcast message to all connected clients
 */
export function broadcast(event, data) {
  if (!wss) return;

  const message = JSON.stringify({ event, data });

  wss.clients.forEach((client) => {
    if (client.readyState === 1) { // WebSocket.OPEN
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
