/**
 * Application Configuration
 *
 * Centralized configuration management with environment variable validation
 */

import { z } from 'zod';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Environment schema validation
const envSchema = z.object({
  // Server
  PORT: z.string().default('3000').transform(Number),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('localhost'),

  // Security
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  API_KEY: z.string().min(16, 'API_KEY must be at least 16 characters'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),

  // Admin
  ADMIN_USERNAME: z.string().default('admin'),
  ADMIN_PASSWORD: z.string().min(8, 'ADMIN_PASSWORD must be at least 8 characters'),

  // Database
  DATABASE_PATH: z.string().default('./data/database.sqlite'),

  // Session
  SESSION_PATH: z.string().default('./data/sessions'),

  // Telegram (optional)
  TELEGRAM_ENABLED: z.string().default('false').transform(v => v === 'true'),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_CHAT_ID: z.string().optional(),

  // Rate limiting
  RATE_LIMIT_WINDOW_MS: z.string().default('900000').transform(Number),
  RATE_LIMIT_MAX_REQUESTS: z.string().default('100').transform(Number),

  // Queue
  QUEUE_MAX_RETRIES: z.string().default('5').transform(Number),
  QUEUE_RETRY_DELAY_MS: z.string().default('5000').transform(Number),
  QUEUE_PROCESS_INTERVAL_MS: z.string().default('10000').transform(Number),

  // File upload
  MAX_FILE_SIZE_MB: z.string().default('50').transform(Number),
  ALLOWED_MIME_TYPES: z.string().default('image/jpeg,image/png,image/gif,video/mp4,video/webm,audio/mpeg,audio/ogg,audio/wav'),

  // Connection retry
  MAX_RECONNECT_ATTEMPTS: z.string().default('5').transform(Number),
  RECONNECT_BASE_DELAY_MS: z.string().default('5000').transform(Number),

  // Logging
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
});

// Parse and validate environment variables
let parsedEnv;
try {
  parsedEnv = envSchema.parse(process.env);
} catch (error) {
  console.error('Environment validation failed:');
  if (error instanceof z.ZodError) {
    error.errors.forEach(err => {
      console.error(`  - ${err.path.join('.')}: ${err.message}`);
    });
  }
  // Use defaults for development
  if (process.env.NODE_ENV !== 'production') {
    console.warn('Using default configuration for development...');
    parsedEnv = {
      PORT: 3000,
      NODE_ENV: 'development',
      HOST: 'localhost',
      JWT_SECRET: 'development-jwt-secret-change-in-production-32chars',
      API_KEY: 'development-api-key',
      SESSION_SECRET: 'development-session-secret-change-in-production',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'admin123',
      DATABASE_PATH: './data/database.sqlite',
      SESSION_PATH: './data/sessions',
      TELEGRAM_ENABLED: false,
      TELEGRAM_BOT_TOKEN: '',
      TELEGRAM_CHAT_ID: '',
      RATE_LIMIT_WINDOW_MS: 900000,
      RATE_LIMIT_MAX_REQUESTS: 100,
      QUEUE_MAX_RETRIES: 5,
      QUEUE_RETRY_DELAY_MS: 5000,
      QUEUE_PROCESS_INTERVAL_MS: 10000,
      MAX_FILE_SIZE_MB: 50,
      ALLOWED_MIME_TYPES: 'image/jpeg,image/png,image/gif,video/mp4,video/webm,audio/mpeg,audio/ogg,audio/wav',
      MAX_RECONNECT_ATTEMPTS: 5,
      RECONNECT_BASE_DELAY_MS: 5000,
      LOG_LEVEL: 'info',
    };
  } else {
    process.exit(1);
  }
}

// Export configuration object
export const config = {
  // Server
  port: parsedEnv.PORT,
  nodeEnv: parsedEnv.NODE_ENV,
  host: parsedEnv.HOST,
  isDev: parsedEnv.NODE_ENV === 'development',
  isProd: parsedEnv.NODE_ENV === 'production',

  // Security
  jwtSecret: parsedEnv.JWT_SECRET,
  apiKey: parsedEnv.API_KEY,
  sessionSecret: parsedEnv.SESSION_SECRET,

  // Admin
  adminUsername: parsedEnv.ADMIN_USERNAME,
  adminPassword: parsedEnv.ADMIN_PASSWORD,

  // Paths
  rootDir: path.resolve(__dirname, '../..'),
  dataDir: path.resolve(__dirname, '../../data'),
  databasePath: path.resolve(__dirname, '../..', parsedEnv.DATABASE_PATH),
  sessionPath: path.resolve(__dirname, '../..', parsedEnv.SESSION_PATH),
  uploadsDir: path.resolve(__dirname, '../../uploads'),

  // Telegram
  telegram: {
    enabled: parsedEnv.TELEGRAM_ENABLED,
    botToken: parsedEnv.TELEGRAM_BOT_TOKEN,
    chatId: parsedEnv.TELEGRAM_CHAT_ID,
  },

  // Rate limiting
  rateLimit: {
    windowMs: parsedEnv.RATE_LIMIT_WINDOW_MS,
    maxRequests: parsedEnv.RATE_LIMIT_MAX_REQUESTS,
  },

  // Queue
  queue: {
    maxRetries: parsedEnv.QUEUE_MAX_RETRIES,
    retryDelayMs: parsedEnv.QUEUE_RETRY_DELAY_MS,
    processIntervalMs: parsedEnv.QUEUE_PROCESS_INTERVAL_MS,
  },

  // File upload
  upload: {
    maxFileSizeMb: parsedEnv.MAX_FILE_SIZE_MB,
    maxFileSize: parsedEnv.MAX_FILE_SIZE_MB * 1024 * 1024,
    allowedMimeTypes: parsedEnv.ALLOWED_MIME_TYPES.split(','),
  },

  // Connection retry
  reconnect: {
    maxAttempts: parsedEnv.MAX_RECONNECT_ATTEMPTS,
    baseDelayMs: parsedEnv.RECONNECT_BASE_DELAY_MS,
  },

  // Logging
  logLevel: parsedEnv.LOG_LEVEL,
};
