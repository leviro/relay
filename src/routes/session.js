/**
 * Session Routes
 *
 * WhatsApp session management endpoints
 */

import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  getConnectionState,
  startConnection,
  deleteSession,
  refreshData,
  getContacts,
  getGroups,
  getChannels,
} from '../services/whatsapp.js';
import { createLogger } from '../lib/logger.js';

const router = Router();
const logger = createLogger('session-routes');

// All session routes require authentication
router.use(requireAuth);

/**
 * GET /session/status - Get current session status
 */
router.get('/status', (req, res) => {
  try {
    const state = getConnectionState();
    res.json({
      success: true,
      data: state,
    });
  } catch (error) {
    logger.error('Get session status error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * POST /session/connect - Start/reconnect session
 */
router.post('/connect', async (req, res) => {
  try {
    logger.info('Manual connection request from admin');
    await startConnection();

    res.json({
      success: true,
      message: 'Connection initiated. Watch for QR code.',
    });

  } catch (error) {
    logger.error('Connect error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * POST /session/logout - Logout and delete session
 */
router.post('/logout', async (req, res) => {
  try {
    logger.info('Logout request from admin');
    await deleteSession();

    res.json({
      success: true,
      message: 'Session logged out and deleted.',
    });

  } catch (error) {
    logger.error('Logout error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * POST /session/refresh - Refresh contacts and groups
 */
router.post('/refresh', async (req, res) => {
  try {
    const counts = await refreshData();

    res.json({
      success: true,
      message: 'Data refreshed successfully',
      data: counts,
    });

  } catch (error) {
    logger.error('Refresh error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /session/contacts - Get all contacts
 */
router.get('/contacts', (req, res) => {
  try {
    const contacts = getContacts();
    res.json({
      success: true,
      data: contacts,
    });
  } catch (error) {
    logger.error('Get contacts error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /session/groups - Get all groups
 */
router.get('/groups', (req, res) => {
  try {
    const groups = getGroups();
    res.json({
      success: true,
      data: groups,
    });
  } catch (error) {
    logger.error('Get groups error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /session/channels - Get all channels
 */
router.get('/channels', (req, res) => {
  try {
    const channels = getChannels();
    res.json({
      success: true,
      data: channels,
    });
  } catch (error) {
    logger.error('Get channels error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

export default router;
