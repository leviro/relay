/**
 * WhatsApp Scheduler - Main Entry Point
 *
 * Production-ready WhatsApp scheduling system using Baileys v7
 */

import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import cors from 'cors';

import { initDatabase } from './database/index.js';
import { ensureAdminExists } from './services/auth.js';
import { initWebSocket } from './websocket/index.js';
import { initWhatsApp } from './services/whatsapp.js';
import { startScheduler } from './services/scheduler.js';
import { startQueueProcessor } from './services/queue.js';
import { logger } from './lib/logger.js';
import { config } from './lib/config.js';

// Routes
import authRoutes from './routes/auth.js';
import apiRoutes from './routes/api.js';
import dashboardRoutes from './routes/dashboard.js';
import sessionRoutes from './routes/session.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = createServer(app);

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", "cdn.jsdelivr.net", "unpkg.com", "cdn.tailwindcss.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "cdn.jsdelivr.net", "fonts.googleapis.com", "cdn.tailwindcss.com"],
      fontSrc: ["'self'", "fonts.gstatic.com", "cdn.jsdelivr.net"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'", "ws:", "wss:", "cdn.jsdelivr.net"],
    },
  },
}));

app.use(cors({
  origin: config.nodeEnv === 'production' ? config.host : true,
  credentials: true
}));

// Body parsing
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(cookieParser(config.sessionSecret));

// View engine setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Static files
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Routes
app.use('/auth', authRoutes);
app.use('/api/v1', apiRoutes);
app.use('/session', sessionRoutes);
app.use('/', dashboardRoutes);

// Error handling middleware
app.use((err, req, res, next) => {
  logger.error('Unhandled error:', err);

  if (req.path.startsWith('/api/')) {
    return res.status(err.status || 500).json({
      success: false,
      error: config.nodeEnv === 'production' ? 'Internal server error' : err.message
    });
  }

  res.status(err.status || 500).render('error', {
    message: config.nodeEnv === 'production' ? 'Something went wrong' : err.message,
    error: config.nodeEnv === 'production' ? {} : err
  });
});

// 404 handler
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({
      success: false,
      error: 'Endpoint not found'
    });
  }
  res.status(404).render('404');
});

/**
 * Initialize and start the application
 */
async function start() {
  try {
    logger.info('Starting WhatsApp Scheduler...');

    // Initialize database
    await initDatabase();
    logger.info('Database initialized');

    // Ensure admin user exists
    await ensureAdminExists();
    logger.info('Admin user ensured');

    // Initialize WebSocket server
    const wss = initWebSocket(server);
    logger.info('WebSocket server initialized');

    // Initialize WhatsApp connection
    await initWhatsApp(wss);
    logger.info('WhatsApp service initialized');

    // Start scheduler worker
    startScheduler();
    logger.info('Scheduler worker started');

    // Start queue processor
    startQueueProcessor();
    logger.info('Queue processor started');

    // Start HTTP server
    server.listen(config.port, () => {
      logger.info(`Server running on http://${config.host}:${config.port}`);
      logger.info(`Environment: ${config.nodeEnv}`);
    });

  } catch (error) {
    logger.error('Failed to start application:', error);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGINT', async () => {
  logger.info('Shutting down gracefully...');
  server.close();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  logger.info('Shutting down gracefully...');
  server.close();
  process.exit(0);
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled rejection at:', promise, 'reason:', reason);
});

// Start the application
start();
