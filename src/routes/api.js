/**
 * API Routes
 *
 * External API endpoints for message sending
 */

import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';

import { requireApiKey, requirePermission, rateLimit } from '../middleware/auth.js';
import { validateBody, schemas } from '../middleware/validation.js';
import { addJob, getJob, getJobs, cancelJob, getQueueStats, JobStatus, MessageType } from '../services/queue.js';
import { getConnectionState, isConnected, normalizeJid, isOnWhatsApp } from '../services/whatsapp.js';
import { config } from '../lib/config.js';
import { createLogger } from '../lib/logger.js';

const router = Router();
const logger = createLogger('api-routes');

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

// Apply rate limiting to all API routes
router.use(rateLimit({
  windowMs: config.rateLimit.windowMs,
  maxRequests: config.rateLimit.maxRequests,
}));

/**
 * GET /api/v1/status - Get WhatsApp connection status
 */
router.get('/status', requireApiKey, (req, res) => {
  const state = getConnectionState();
  res.json({
    success: true,
    data: {
      connected: isConnected(),
      status: state.status,
      phoneNumber: state.phoneNumber,
      name: state.name,
    },
  });
});

/**
 * POST /api/v1/send - Send a message
 */
router.post('/send',
  requireApiKey,
  requirePermission('send'),
  upload.single('media'),
  async (req, res) => {
    try {
      let { jid, type = 'text', text, media, caption, schedule_at } = req.body;

      // Validate JID
      const normalizedJid = normalizeJid(jid);
      if (!normalizedJid) {
        return res.status(400).json({
          success: false,
          error: 'Invalid JID format',
        });
      }

      // Handle uploaded file
      let mediaPath = null;
      let mediaUrl = null;

      if (req.file) {
        mediaPath = req.file.path;
      } else if (media) {
        // Check if it's a URL or a path
        if (media.startsWith('http://') || media.startsWith('https://')) {
          mediaUrl = media;
        } else {
          mediaPath = media;
        }
      }

      // Validate based on type
      if (type === 'text' && !text) {
        return res.status(400).json({
          success: false,
          error: 'Text is required for text messages',
        });
      }

      if (['image', 'video', 'audio'].includes(type) && !mediaPath && !mediaUrl) {
        return res.status(400).json({
          success: false,
          error: 'Media file or URL is required for media messages',
        });
      }

      // Add to queue
      const job = addJob({
        jid: normalizedJid,
        type,
        text,
        mediaPath,
        mediaUrl,
        caption,
        scheduleAt: schedule_at || null,
      });

      logger.info(`API: Job ${job.jobId} created by key ${req.apiKey.name}`);

      res.status(201).json({
        success: true,
        data: {
          jobId: job.jobId,
          jid: job.jid,
          type: job.type,
          status: job.status,
          scheduledAt: schedule_at || null,
        },
      });

    } catch (error) {
      logger.error('API send error:', error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  }
);

/**
 * GET /api/v1/jobs - List jobs
 */
router.get('/jobs', requireApiKey, (req, res) => {
  try {
    const { status, limit = '50', offset = '0' } = req.query;

    const jobs = getJobs({
      status: status || null,
      limit: parseInt(limit, 10),
      offset: parseInt(offset, 10),
    });

    res.json({
      success: true,
      data: jobs.map(job => ({
        jobId: job.job_id,
        jid: job.jid,
        type: job.type,
        status: job.status,
        attempts: job.attempts,
        maxAttempts: job.max_attempts,
        scheduledAt: job.schedule_at,
        createdAt: job.created_at,
        processedAt: job.processed_at,
        lastError: job.last_error,
      })),
    });

  } catch (error) {
    logger.error('API get jobs error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /api/v1/jobs/:jobId - Get job details
 */
router.get('/jobs/:jobId', requireApiKey, (req, res) => {
  try {
    const job = getJob(req.params.jobId);

    if (!job) {
      return res.status(404).json({
        success: false,
        error: 'Job not found',
      });
    }

    res.json({
      success: true,
      data: {
        jobId: job.job_id,
        jid: job.jid,
        type: job.type,
        text: job.text,
        mediaPath: job.media_path,
        mediaUrl: job.media_url,
        caption: job.caption,
        status: job.status,
        attempts: job.attempts,
        maxAttempts: job.max_attempts,
        scheduledAt: job.schedule_at,
        createdAt: job.created_at,
        updatedAt: job.updated_at,
        processedAt: job.processed_at,
        lastError: job.last_error,
      },
    });

  } catch (error) {
    logger.error('API get job error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * DELETE /api/v1/jobs/:jobId - Cancel a job
 */
router.delete('/jobs/:jobId', requireApiKey, requirePermission('send'), async (req, res) => {
  try {
    cancelJob(req.params.jobId);

    res.json({
      success: true,
      message: 'Job cancelled successfully',
    });

  } catch (error) {
    logger.error('API cancel job error:', error);
    res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /api/v1/queue/stats - Get queue statistics
 */
router.get('/queue/stats', requireApiKey, (req, res) => {
  try {
    const stats = getQueueStats();

    res.json({
      success: true,
      data: stats,
    });

  } catch (error) {
    logger.error('API queue stats error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * POST /api/v1/check - Check if number is on WhatsApp
 */
router.post('/check', requireApiKey, async (req, res) => {
  try {
    const { jid } = req.body;

    if (!jid) {
      return res.status(400).json({
        success: false,
        error: 'JID is required',
      });
    }

    if (!isConnected()) {
      return res.status(503).json({
        success: false,
        error: 'WhatsApp is not connected',
      });
    }

    const exists = await isOnWhatsApp(jid);

    res.json({
      success: true,
      data: {
        jid: normalizeJid(jid),
        exists,
      },
    });

  } catch (error) {
    logger.error('API check error:', error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

export default router;
