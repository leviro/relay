/**
 * Application Configuration
 *
 * Centralized configuration management with environment variable validation
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { proxyUrlError } from "./proxyUrl.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "../..");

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

  /**
   * Where the writable directories live: `data/`, `uploads/`, `gallery/`,
   * `logs/`.
   *
   * Defaults to the repository root, which is what a bare `npm start` wants.
   * It is settable because those four are the only state on disk, and a
   * container deployment keeps them on a mounted volume rather than inside the
   * image — and because a test that uploads a file has to be able to write
   * somewhere disposable rather than into the operator's own gallery.
   */
  DATA_ROOT: z.string().optional(),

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

/**
 * Where a developer's generated secrets live between restarts.
 *
 * They have to survive a restart or every `node --watch` reload would change
 * `SESSION_SECRET`, and that key is what the stored Baileys credentials are
 * encrypted under — a fresh one on each boot means re-pairing the phone every
 * time. `data/` is gitignored, so these never leave the machine that made
 * them, which is the whole difference between this and a value committed to
 * the repository.
 */
const DEV_SECRETS_FILE = path.join(PROJECT_ROOT, "data", ".dev-secrets.json");

/**
 * Stop, loudly.
 *
 * Throws under `NODE_ENV=test` rather than calling `process.exit`, because a
 * config module that kills the process takes the whole Jest worker with it and
 * reports as an unexplained crash.
 *
 * @param {string} message
 * @returns {never}
 */
function refuseToStart(message) {
  console.error(message);
  if (process.env.NODE_ENV === "test") throw new Error(message);
  return process.exit(1);
}

/** @param {unknown} error */
function reportIssues(error) {
  console.error("Environment validation failed:");
  if (error instanceof z.ZodError) {
    error.issues.forEach((err) => {
      console.error(`  - ${err.path.join(".")}: ${err.message}`);
    });
  }
}

/**
 * Read (or create) this machine's generated development secrets.
 *
 * @returns {Record<string, string>}
 */
function localDevSecrets() {
  try {
    const stored = JSON.parse(fs.readFileSync(DEV_SECRETS_FILE, "utf8"));
    if (stored && typeof stored === "object") return stored;
  } catch {
    // Missing or unreadable — generate a fresh set below.
  }

  const generated = {
    JWT_SECRET: crypto.randomBytes(32).toString("hex"),
    SESSION_SECRET: crypto.randomBytes(32).toString("hex"),
    // Long enough not to be guessable, short enough to retype from the banner.
    ADMIN_PASSWORD: crypto.randomBytes(9).toString("base64url"),
  };
  try {
    fs.mkdirSync(path.dirname(DEV_SECRETS_FILE), { recursive: true });
    fs.writeFileSync(DEV_SECRETS_FILE, JSON.stringify(generated, null, 2), {
      mode: 0o600,
    });
  } catch (error) {
    console.warn(
      `Could not save the generated development secrets (${error.message}); ` +
        "they will be different after the next restart.",
    );
  }
  return generated;
}

// Parse and validate environment variables.
//
// There is exactly one substitution rule, and it is not "anything that is not
// production". `NODE_ENV` unset — running `node src/index.js` directly, or
// copying `.env.example` and forgetting the line — used to be enough to boot
// with `admin`/`admin123`, fixed secrets published in this file, and a CORS
// policy that allowed every origin. That is the shape of a real incident, so
// the substitution now requires someone to have said `development` or `test`
// out loud, and even then the values are generated rather than known.
let parsedEnv;
/** The password printed at boot, when this install generated one. */
let generatedAdminPassword = null;

try {
  parsedEnv = envSchema.parse(process.env);
} catch (error) {
  reportIssues(error);

  const declared = process.env.NODE_ENV;
  if (declared !== "development" && declared !== "test") {
    refuseToStart(
      "\nRefusing to start with an invalid environment.\n" +
        "Set the variables listed above — see .env.example.\n" +
        "Generated stand-ins are only used when NODE_ENV is explicitly " +
        `"development" or "test"; it is currently ${
          declared ? `"${declared}"` : "unset"
        }.`,
    );
  }

  const local = localDevSecrets();
  const supplied = (name) => process.env[name]?.trim();
  if (!supplied("ADMIN_PASSWORD")) {
    generatedAdminPassword = local.ADMIN_PASSWORD;
  }

  try {
    // Re-parsed rather than replaced with a literal, so every other variable
    // the developer *did* set (PORT, LOG_LEVEL, WA_PROXY_URL…) is still
    // honoured. The old fallback threw all of them away.
    parsedEnv = envSchema.parse({
      ...process.env,
      JWT_SECRET: supplied("JWT_SECRET") || local.JWT_SECRET,
      SESSION_SECRET: supplied("SESSION_SECRET") || local.SESSION_SECRET,
      ADMIN_PASSWORD: supplied("ADMIN_PASSWORD") || local.ADMIN_PASSWORD,
    });
  } catch (secondError) {
    reportIssues(secondError);
    refuseToStart(
      "\nThese cannot be substituted — they are malformed rather than " +
        "missing. Fix them and start again.",
    );
  }

  if (declared === "development") {
    console.warn(
      `\n  Development configuration: secrets were generated and saved to\n` +
        `  ${path.relative(PROJECT_ROOT, DEV_SECRETS_FILE)} (gitignored).\n` +
        (generatedAdminPassword
          ? `  Sign in as "${parsedEnv.ADMIN_USERNAME}" with password: ${generatedAdminPassword}\n`
          : "") +
        "  Set JWT_SECRET, SESSION_SECRET and ADMIN_PASSWORD in .env before " +
        "deploying anywhere.\n",
    );
  }
}

/**
 * The root of everything this app writes.
 *
 * Resolved against the process's working directory when relative, so
 * `DATA_ROOT=./var` means what it looks like.
 */
const dataRoot = parsedEnv.DATA_ROOT
  ? path.resolve(parsedEnv.DATA_ROOT)
  : path.resolve(__dirname, "../..");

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
  // True when nobody supplied ADMIN_PASSWORD and this machine's development
  // secrets file did. `ensureAdminExists` re-applies it, so the password
  // printed in the boot banner is always the one that works — otherwise the
  // first boot's value would be stored forever and the banner would be
  // quietly wrong from the second boot onwards.
  adminPasswordIsGenerated: Boolean(generatedAdminPassword),

  // Paths. `rootDir` is the code; `dataRoot` is the state, which a container
  // keeps on a mounted volume.
  rootDir: path.resolve(__dirname, "../.."),
  dataDir: path.join(dataRoot, "data"),
  uploadsDir: path.join(dataRoot, "uploads"),
  // Kept outside uploadsDir so the send-path cleanup, which sweeps transient
  // uploads, can never reach a file the user chose to keep.
  galleryDir: path.join(dataRoot, "gallery"),
  logsDir: path.join(dataRoot, "logs"),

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
