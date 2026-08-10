/**
 * Application Configuration
 *
 * Centralized configuration management with environment variable validation
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { proxyUrlError } from "./proxyUrl.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Environment schema validation
const envSchema = z.object({
  // Server
  PORT: z.string().default("3000").transform(Number),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  HOST: z.string().default("localhost"),
  // The externally reachable origin of this installation. Only used where a
  // third party has to be told where to send the browser back to — today, the
  // Google Drive OAuth redirect, which must match a URI registered on the
  // operator's own OAuth client.
  APP_BASE_URL: z.string().default(""),
  TRUST_PROXY: z
    .string()
    .default("loopback, linklocal, uniquelocal")
    .transform((value) => {
      if (value === "false") return false;
      if (value === "true") return true;
      if (/^\d+$/.test(value)) return Number(value);
      return value;
    }),

  // Security
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET must be at least 32 characters"),
  // Encrypts the stored Baileys credentials (see lib/waSessionCrypto.js).
  // Optional, and it falls back to SESSION_SECRET so an existing install keeps
  // reading what it already wrote. Whichever value is in force, changing it
  // makes every stored WhatsApp key undecryptable and forces a re-pair.
  WA_SESSION_ENCRYPTION_KEY: z
    .string()
    .min(32, "WA_SESSION_ENCRYPTION_KEY must be at least 32 characters")
    .optional()
    .or(z.literal("").transform(() => undefined)),

  // Admin
  ADMIN_USERNAME: z.string().default("admin"),
  ADMIN_PASSWORD: z
    .string()
    .min(8, "ADMIN_PASSWORD must be at least 8 characters"),

  // Telegram (optional)
  TELEGRAM_ENABLED: z
    .string()
    .default("false")
    .transform((v) => v === "true"),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_CHAT_ID: z.string().optional(),
  // Personal-account (MTProto) login, separate from the bot above. From
  // https://my.telegram.org/apps — required only if a Telegram user session
  // is actually connected, so left optional here rather than gating startup.
  TELEGRAM_API_ID: z.string().optional(),
  TELEGRAM_API_HASH: z.string().optional(),

  // Rate limiting
  RATE_LIMIT_WINDOW_MS: z.string().default("900000").transform(Number),
  RATE_LIMIT_MAX_REQUESTS: z.string().default("100").transform(Number),

  // Queue
  QUEUE_MAX_RETRIES: z.string().default("5").transform(Number),
  QUEUE_RETRY_DELAY_MS: z.string().default("5000").transform(Number),
  MESSAGE_RATE_LIMIT_MAX: z
    .string()
    .default("20")
    .transform(Number)
    .pipe(z.number().int().positive()),
  MESSAGE_RATE_LIMIT_DURATION_MS: z
    .string()
    .default("60000")
    .transform(Number)
    .pipe(z.number().int().positive()),
  MESSAGE_MIN_INTERVAL_MS: z
    .string()
    .default("3000")
    .transform(Number)
    .pipe(z.number().int().nonnegative()),
  MESSAGE_INTERVAL_JITTER_MS: z
    .string()
    .default("3000")
    .transform(Number)
    .pipe(z.number().int().nonnegative()),
  WHATSAPP_DISCONNECTED_PAUSE_MS: z
    .string()
    .default("15000")
    .transform(Number)
    .pipe(z.number().int().positive()),
  CONTACT_LOOKUP_MIN_DELAY_MS: z
    .string()
    .default("1800")
    .transform(Number)
    .pipe(z.number().int().positive()),
  CONTACT_LOOKUP_JITTER_MS: z
    .string()
    .default("1200")
    .transform(Number)
    .pipe(z.number().int().nonnegative()),
  // Outbound proxy for the WhatsApp connection — the Baileys socket and its
  // media uploads/downloads leave through this address instead of the
  // server's own. Scheme-checked here so a typo fails at boot with a named
  // variable, not at the first reconnect with a socket error. The Settings
  // page can override this per-install (custom URL or forced-direct).
  WA_PROXY_URL: z
    .string()
    .default("")
    .transform((value) => value.trim())
    .refine((value) => !value || proxyUrlError(value) === null, {
      message: "must be an http(s):// or socks…:// proxy URL",
    })
    .transform((value) => value || null),

  WORKER_MODE: z.enum(["separate", "single"]).default("separate"),

  // Telegram send queue. Telegram's documented ceiling is ~30 messages/second
  // overall and ~20/minute per group, so the defaults stay well under both.
  TELEGRAM_QUEUE_CONCURRENCY: z
    .string()
    .default("3")
    .transform(Number)
    .pipe(z.number().int().positive()),
  TELEGRAM_RATE_LIMIT_MAX: z
    .string()
    .default("20")
    .transform(Number)
    .pipe(z.number().int().positive()),
  TELEGRAM_RATE_LIMIT_DURATION_MS: z
    .string()
    .default("60000")
    .transform(Number)
    .pipe(z.number().int().positive()),

  // Backups. One at a time by default: a backup is a full archive of the
  // database plus the gallery, and running two together doubles the disk and
  // the upload bandwidth for no gain.
  BACKUP_CONCURRENCY: z
    .string()
    .default("1")
    .transform(Number)
    .pipe(z.number().int().positive()),

  // File upload
  MAX_FILE_SIZE_MB: z.string().default("50").transform(Number),
  // Default ceiling for the media gallery. The effective limit is stored in
  // Settings and editable from the UI; this is the value a fresh install
  // starts with and the hard maximum an administrator can raise it to.
  GALLERY_MAX_MB: z
    .string()
    .default("2048")
    .transform(Number)
    .pipe(z.number().int().positive()),
  GALLERY_MAX_LIMIT_MB: z
    .string()
    .default("51200")
    .transform(Number)
    .pipe(z.number().int().positive()),
  ALLOWED_MIME_TYPES: z
    .string()
    .default(
      "image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/ogg,audio/wav,audio/mp3,audio/m4a,audio/mp4,audio/aac,audio/flac,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.oasis.opendocument.text,application/vnd.oasis.opendocument.spreadsheet,application/vnd.oasis.opendocument.presentation,application/rtf,application/zip,application/x-zip-compressed,application/x-7z-compressed,application/x-rar-compressed,application/vnd.rar,application/gzip,application/x-tar,application/json,application/xml,text/xml,text/plain,text/csv,text/markdown",
    ),

  // Connection retry. Reconnection is unbounded (see services/retry.js); this
  // is how many attempts pass before the operator is told it is still down.
  MAX_RECONNECT_ATTEMPTS: z.string().default("5").transform(Number),
  RECONNECT_BASE_DELAY_MS: z.string().default("5000").transform(Number),

  // Logging
  LOG_LEVEL: z
    .enum(["trace", "debug", "info", "warn", "error", "fatal"])
    .default("info"),
});

// Parse and validate environment variables
let parsedEnv;
try {
  parsedEnv = envSchema.parse(process.env);
} catch (error) {
  console.error("Environment validation failed:");
  if (error instanceof z.ZodError) {
    error.issues.forEach((err) => {
      console.error(`  - ${err.path.join(".")}: ${err.message}`);
    });
  }
  // Use defaults for development
  if (process.env.NODE_ENV !== "production") {
    console.warn("Using default configuration for development...");
    parsedEnv = {
      PORT: 3000,
      NODE_ENV: "development",
      HOST: "localhost",
      APP_BASE_URL: "",
      TRUST_PROXY: "loopback, linklocal, uniquelocal",
      JWT_SECRET: "development-jwt-secret-change-in-production-32chars",
      SESSION_SECRET: "development-session-secret-change-in-production",
      WA_SESSION_ENCRYPTION_KEY:
        process.env.WA_SESSION_ENCRYPTION_KEY?.trim() || undefined,
      ADMIN_USERNAME: "admin",
      ADMIN_PASSWORD: "admin123",
      TELEGRAM_ENABLED: false,
      TELEGRAM_BOT_TOKEN: "",
      TELEGRAM_CHAT_ID: "",
      TELEGRAM_API_ID: "",
      TELEGRAM_API_HASH: "",
      RATE_LIMIT_WINDOW_MS: 900000,
      RATE_LIMIT_MAX_REQUESTS: 100,
      QUEUE_MAX_RETRIES: 5,
      QUEUE_RETRY_DELAY_MS: 5000,
      MESSAGE_RATE_LIMIT_MAX: 20,
      MESSAGE_RATE_LIMIT_DURATION_MS: 60000,
      MESSAGE_MIN_INTERVAL_MS: 3000,
      MESSAGE_INTERVAL_JITTER_MS: 3000,
      WHATSAPP_DISCONNECTED_PAUSE_MS: 15000,
      CONTACT_LOOKUP_MIN_DELAY_MS: 1800,
      CONTACT_LOOKUP_JITTER_MS: 1200,
      WA_PROXY_URL: process.env.WA_PROXY_URL?.trim() || null,
      WORKER_MODE: process.env.WORKER_MODE === "single" ? "single" : "separate",
      TELEGRAM_QUEUE_CONCURRENCY: 3,
      TELEGRAM_RATE_LIMIT_MAX: 20,
      TELEGRAM_RATE_LIMIT_DURATION_MS: 60000,
      BACKUP_CONCURRENCY: 1,
      MAX_FILE_SIZE_MB: 50,
      GALLERY_MAX_MB: 2048,
      GALLERY_MAX_LIMIT_MB: 51200,
      ALLOWED_MIME_TYPES:
        "image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/ogg,audio/wav,audio/mp3,audio/m4a,audio/mp4,audio/aac,audio/flac,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.oasis.opendocument.text,application/vnd.oasis.opendocument.spreadsheet,application/vnd.oasis.opendocument.presentation,application/rtf,application/zip,application/x-zip-compressed,application/x-7z-compressed,application/x-rar-compressed,application/vnd.rar,application/gzip,application/x-tar,application/json,application/xml,text/xml,text/plain,text/csv,text/markdown",
      MAX_RECONNECT_ATTEMPTS: 5,
      RECONNECT_BASE_DELAY_MS: 5000,
      LOG_LEVEL: "info",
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
  appBaseUrl:
    parsedEnv.APP_BASE_URL?.replace(/\/+$/, "") ||
    `http://${parsedEnv.HOST}:${parsedEnv.PORT}`,
  trustProxy: parsedEnv.TRUST_PROXY,
  isDev: parsedEnv.NODE_ENV === "development",
  isProd: parsedEnv.NODE_ENV === "production",

  // Security
  jwtSecret: parsedEnv.JWT_SECRET,
  sessionSecret: parsedEnv.SESSION_SECRET,
  // The key the WhatsApp credentials are encrypted under, and whether it came
  // from its own variable. The fallback is deliberate: an install that never
  // sets the dedicated key keeps decrypting what it already wrote, and setting
  // it later is the same breaking change as rotating it.
  waSessionEncryptionKey:
    parsedEnv.WA_SESSION_ENCRYPTION_KEY || parsedEnv.SESSION_SECRET,
  waSessionKeyIsDedicated: Boolean(parsedEnv.WA_SESSION_ENCRYPTION_KEY),

  // Admin
  adminUsername: parsedEnv.ADMIN_USERNAME,
  adminPassword: parsedEnv.ADMIN_PASSWORD,

  // Paths
  rootDir: path.resolve(__dirname, "../.."),
  dataDir: path.resolve(__dirname, "../../data"),
  uploadsDir: path.resolve(__dirname, "../../uploads"),
  // Kept outside uploadsDir so the send-path cleanup, which sweeps transient
  // uploads, can never reach a file the user chose to keep.
  galleryDir: path.resolve(__dirname, "../../gallery"),
  logsDir: path.resolve(__dirname, "../../logs"),

  // Telegram
  telegram: {
    enabled: parsedEnv.TELEGRAM_ENABLED,
    botToken: parsedEnv.TELEGRAM_BOT_TOKEN,
    chatId: parsedEnv.TELEGRAM_CHAT_ID,
    // Personal-account (MTProto) API credentials, from my.telegram.org.
    apiId: parsedEnv.TELEGRAM_API_ID ? Number(parsedEnv.TELEGRAM_API_ID) : null,
    apiHash: parsedEnv.TELEGRAM_API_HASH || null,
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
    rateLimitMax: parsedEnv.MESSAGE_RATE_LIMIT_MAX,
    rateLimitDurationMs: parsedEnv.MESSAGE_RATE_LIMIT_DURATION_MS,
    disconnectedPauseMs: parsedEnv.WHATSAPP_DISCONNECTED_PAUSE_MS,
    messageMinIntervalMs: parsedEnv.MESSAGE_MIN_INTERVAL_MS,
    messageIntervalJitterMs: parsedEnv.MESSAGE_INTERVAL_JITTER_MS,
  },

  whatsapp: {
    contactLookupMinDelayMs: parsedEnv.CONTACT_LOOKUP_MIN_DELAY_MS,
    contactLookupJitterMs: parsedEnv.CONTACT_LOOKUP_JITTER_MS,
    // The .env-supplied default; Settings may override it. Resolution lives
    // in src/services/connectionProxy.js — read that, not this, to know what
    // a reconnect will actually use.
    proxyUrl: parsedEnv.WA_PROXY_URL,
  },

  workerMode: parsedEnv.WORKER_MODE,

  // Telegram send queue (separate from the WhatsApp message queue).
  telegramQueue: {
    concurrency: parsedEnv.TELEGRAM_QUEUE_CONCURRENCY,
    rateLimitMax: parsedEnv.TELEGRAM_RATE_LIMIT_MAX,
    rateLimitDurationMs: parsedEnv.TELEGRAM_RATE_LIMIT_DURATION_MS,
  },

  // File upload
  upload: {
    maxFileSizeMb: parsedEnv.MAX_FILE_SIZE_MB,
    maxFileSize: parsedEnv.MAX_FILE_SIZE_MB * 1024 * 1024,
    // Trimmed: an operator writing the list across several lines in `.env`
    // otherwise ends up with types that can never match a real header.
    allowedMimeTypes: parsedEnv.ALLOWED_MIME_TYPES.split(",")
      .map((type) => type.trim())
      .filter(Boolean),
  },

  // Scheduled backups. The queue is separate from the send queues for the same
  // reason Telegram's is: a nightly archive upload must not wait behind the
  // WhatsApp throttle, and must not stall when the Baileys socket is down.
  backups: {
    concurrency: parsedEnv.BACKUP_CONCURRENCY,
  },

  // Media gallery
  gallery: {
    defaultMaxBytes: parsedEnv.GALLERY_MAX_MB * 1024 * 1024,
    // Upper bound on what the Settings page may set, so a typo can't be used
    // to fill the disk.
    hardMaxBytes: parsedEnv.GALLERY_MAX_LIMIT_MB * 1024 * 1024,
  },

  // Connection retry
  reconnect: {
    maxAttempts: parsedEnv.MAX_RECONNECT_ATTEMPTS,
    baseDelayMs: parsedEnv.RECONNECT_BASE_DELAY_MS,
  },

  // Logging
  logLevel: parsedEnv.LOG_LEVEL,
};
