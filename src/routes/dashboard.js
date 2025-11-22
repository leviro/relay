/**
 * Dashboard Routes
 *
 * Admin dashboard web interface
 */

import { Router } from 'express';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';

import { requireAuth } from '../middleware/auth.js';
import { validateBody, schemas } from '../middleware/validation.js';
import { getConnectionState, getContacts, getGroups, getChannels, normalizeJid } from '../services/whatsapp.js';
import { addJob, getJobs, getJob, cancelJob, deleteJob, getQueueStats, JobStatus, MessageType } from '../services/queue.js';
import { getUpcomingScheduled, rescheduleMessage, getScheduledCountByDate } from '../services/scheduler.js';
import { createApiKey, getApiKeys, revokeApiKey, deleteApiKey } from '../services/auth.js';
import { getDb } from '../database/index.js';
import { config } from '../lib/config.js';
import { createLogger } from '../lib/logger.js';

const router = Router();
const logger = createLogger('dashboard-routes');

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = config.uploadsDir;
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true, mode: 0o700 });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: config.upload.maxFileSize,
  },
  fileFilter: (req, file, cb) => {
    if (config.upload.allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type: ${file.mimetype}`), false);
    }
  },
});

/**
 * GET / - Dashboard home
 */
router.get('/', requireAuth, (req, res) => {
  const state = getConnectionState();
  const stats = getQueueStats();
  const upcoming = getUpcomingScheduled(5);

  res.render('dashboard/index', {
    title: 'Dashboard - WhatsApp Scheduler',
    user: req.user,
    connectionState: state,
    stats,
    upcoming,
  });
});

/**
 * GET /session - Session management page
 */
router.get('/session', requireAuth, (req, res) => {
  const state = getConnectionState();

  res.render('dashboard/session', {
    title: 'Session - WhatsApp Scheduler',
    user: req.user,
    connectionState: state,
  });
});

/**
 * GET /compose - Compose message page
 */
router.get('/compose', requireAuth, (req, res) => {
  const contacts = getContacts();
  const groups = getGroups();
  const channels = getChannels();
  const state = getConnectionState();

  res.render('dashboard/compose', {
    title: 'Compose Message - WhatsApp Scheduler',
    user: req.user,
    contacts,
    groups,
    channels,
    connectionState: state,
  });
});

/**
 * POST /compose - Send/schedule message
 */
router.post('/compose', requireAuth, upload.single('media'), async (req, res) => {
  try {
    const { targetType, target, customNumber, messageType, text, caption, scheduleAt } = req.body;

    // Determine JID
    let jid;
    if (targetType === 'custom') {
      jid = customNumber;
    } else {
      jid = target;
    }

    if (!jid) {
      return res.status(400).json({
        success: false,
        error: 'Target is required',
      });
    }

    const normalizedJid = normalizeJid(jid);
    if (!normalizedJid) {
      return res.status(400).json({
        success: false,
        error: 'Invalid target format',
      });
    }

    // Handle media
    let mediaPath = null;
    if (req.file) {
      mediaPath = req.file.path;
    }

    // Validate message type requirements
    if (messageType === 'text' && !text) {
      return res.status(400).json({
        success: false,
        error: 'Text is required for text messages',
      });
    }

    if (['image', 'video', 'audio'].includes(messageType) && !mediaPath) {
      return res.status(400).json({
        success: false,
        error: 'Media file is required',
      });
    }

    // Create job
    const job = addJob({
      jid: normalizedJid,
      type: messageType,
      text: messageType === 'text' ? text : null,
      mediaPath,
      caption: ['image', 'video'].includes(messageType) ? (caption || text) : null,
      scheduleAt: scheduleAt || null,
    });

    logger.info(`Dashboard: Job ${job.jobId} created by ${req.user.username}`);

    res.json({
      success: true,
      message: scheduleAt ? 'Message scheduled successfully' : 'Message queued for sending',
      data: job,
    });

  } catch (error) {
    logger.error('Compose error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /queue - Message queue page
 */
router.get('/queue', requireAuth, (req, res) => {
  const { status, page = 1, limit = 20 } = req.query;
  const offset = (page - 1) * limit;

  const jobs = getJobs({ status: status || null, limit: parseInt(limit, 10), offset });
  const stats = getQueueStats();

  res.render('dashboard/queue', {
    title: 'Message Queue - WhatsApp Scheduler',
    user: req.user,
    jobs,
    stats,
    currentPage: parseInt(page, 10),
    currentStatus: status || 'all',
  });
});

/**
 * POST /queue/:jobId/cancel - Cancel a job
 */
router.post('/queue/:jobId/cancel', requireAuth, (req, res) => {
  try {
    cancelJob(req.params.jobId);

    res.json({
      success: true,
      message: 'Job cancelled successfully',
    });

  } catch (error) {
    logger.error('Cancel job error:', error);
    res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * DELETE /queue/:jobId - Delete a job
 */
router.delete('/queue/:jobId', requireAuth, (req, res) => {
  try {
    const deleted = deleteJob(req.params.jobId);

    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: 'Job not found',
      });
    }

    res.json({
      success: true,
      message: 'Job deleted successfully',
    });

  } catch (error) {
    logger.error('Delete job error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * POST /queue/:jobId/reschedule - Reschedule a job
 */
router.post('/queue/:jobId/reschedule', requireAuth, async (req, res) => {
  try {
    const { scheduleAt } = req.body;

    if (!scheduleAt) {
      return res.status(400).json({
        success: false,
        error: 'Schedule time is required',
      });
    }

    const job = rescheduleMessage(req.params.jobId, scheduleAt);

    res.json({
      success: true,
      message: 'Job rescheduled successfully',
      data: job,
    });

  } catch (error) {
    logger.error('Reschedule job error:', error);
    res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /scheduled - Scheduled messages page
 */
router.get('/scheduled', requireAuth, (req, res) => {
  const upcoming = getUpcomingScheduled(50);
  const countByDate = getScheduledCountByDate();

  res.render('dashboard/scheduled', {
    title: 'Scheduled Messages - WhatsApp Scheduler',
    user: req.user,
    upcoming,
    countByDate,
  });
});

/**
 * GET /api-keys - API keys management page
 */
router.get('/api-keys', requireAuth, (req, res) => {
  const keys = getApiKeys();

  res.render('dashboard/api-keys', {
    title: 'API Keys - WhatsApp Scheduler',
    user: req.user,
    keys,
  });
});

/**
 * POST /api-keys - Create new API key
 */
router.post('/api-keys', requireAuth, async (req, res) => {
  try {
    const { name, permissions, expiresAt } = req.body;

    if (!name) {
      return res.status(400).json({
        success: false,
        error: 'Name is required',
      });
    }

    const result = await createApiKey(
      name,
      permissions || ['send'],
      expiresAt || null
    );

    res.json({
      success: true,
      message: 'API key created. Save it now, it won\'t be shown again!',
      data: result,
    });

  } catch (error) {
    logger.error('Create API key error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * POST /api-keys/:id/revoke - Revoke an API key
 */
router.post('/api-keys/:id/revoke', requireAuth, (req, res) => {
  try {
    const revoked = revokeApiKey(req.params.id);

    if (!revoked) {
      return res.status(404).json({
        success: false,
        error: 'API key not found',
      });
    }

    res.json({
      success: true,
      message: 'API key revoked successfully',
    });

  } catch (error) {
    logger.error('Revoke API key error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * DELETE /api-keys/:id - Delete an API key
 */
router.delete('/api-keys/:id', requireAuth, (req, res) => {
  try {
    const deleted = deleteApiKey(req.params.id);

    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: 'API key not found',
      });
    }

    res.json({
      success: true,
      message: 'API key deleted successfully',
    });

  } catch (error) {
    logger.error('Delete API key error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /logs - System logs page
 */
router.get('/logs', requireAuth, (req, res) => {
  const { level, page = 1, limit = 50 } = req.query;
  const offset = (page - 1) * limit;

  const db = getDb();

  let query = 'SELECT * FROM logs';
  const params = [];

  if (level) {
    query += ' WHERE level = ?';
    params.push(level);
  }

  query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit, 10), offset);

  const logs = db.prepare(query).all(...params);

  res.render('dashboard/logs', {
    title: 'System Logs - WhatsApp Scheduler',
    user: req.user,
    logs,
    currentPage: parseInt(page, 10),
    currentLevel: level || 'all',
  });
});

/**
 * GET /settings - Settings page
 */
router.get('/settings', requireAuth, (req, res) => {
  res.render('dashboard/settings', {
    title: 'Settings - WhatsApp Scheduler',
    user: req.user,
  });
});

export default router;
