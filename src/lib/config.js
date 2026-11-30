/**
 * Application Configuration
 *
 * Centralized configuration management with environment variable validation
 */

import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { proxyUrlError } from "./proxyUrl.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "../..");

/**
 * Normalise a configured bind address: surrounding whitespace is trimmed,
 * and a bracketed IPv6 address (`[::1]`) is stored bare (`::1`) — Node's
 * `server.listen` does a DNS lookup on the bracketed form and fails, while
 * the bare form binds. Blank or unset returns `undefined`, which is how
 * "not configured" is spelled for `APP_BIND_ADDRESS`.
 *
 * @param {string | undefined} value
 * @returns {string | undefined}
 */
function normalizeBindAddress(value) {
  if (!value?.trim()) return undefined;
  const trimmed = value.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Whether a value is a usable bind address: an IP address or a hostname —
 * never a port, a URL, or a CIDR. A dotted quad that is not a valid IPv4
 * address (`256.0.0.1`, `1.2.3.4.5`) is not a hostname either: every label
 * is numeric, so it can only be an IP address, and a bad one at that.
 * Blank or unset is valid: it means "not configured".
 *
 * @param {string | undefined} value
 * @returns {boolean}
 */
function isBindAddress(value) {
  if (!value?.trim()) return true;
  const trimmed = value.trim();
  if (trimmed.startsWith("[") || trimmed.endsWith("]")) {
    return (
      trimmed.startsWith("[") &&
      trimmed.endsWith("]") &&
      net.isIP(trimmed.slice(1, -1)) === 6
    );
  }
  if (net.isIP(trimmed) !== 0) return true;
  const labels = trimmed.split(".");
  if (labels.every((label) => /^\d+$/.test(label))) return false;
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/.test(
    trimmed,
  );
}

/**
 * Whether a value is a bare origin: an `http(s)` URL with a host (and
 * optional port) and nothing else — no path, query, fragment, or userinfo.
 * A lone trailing slash is tolerated (and stripped where the value is
 * exposed); anything after the host is refused, because an origin with a
 * path in it never matches the origin a browser actually sends. Blank or
 * unset is valid: it means "not configured".
 *
 * @param {string | undefined} value
 * @returns {boolean}
 */
function isBareOrigin(value) {
  if (!value?.trim()) return true;
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return false;
  }
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    url.username === "" &&
    url.password === "" &&
    (url.pathname === "" || url.pathname === "/") &&
    url.search === "" &&
    url.hash === ""
  );
}

// Environment schema validation.
//
// Numeric values are range-checked here, not with a bare `Number()`: `Number`
// happily returns `NaN` for `PORT=abc`, and `NaN` sailed through the old
// schema into `server.listen(NaN)`. Every numeric field below ends in an
// `.int()` pipe (which rejects `NaN`) with the range the value is meaningful
// in, so a typo fails at boot with the variable named instead of at runtime.
const envSchema = z.object({
  // Server
  PORT: z
    .string()
    .default("3000")
    .transform(Number)
    .pipe(z.number().int().min(1).max(65535)),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  HOST: z.string().default("localhost"),
  // The address the API listens on. An explicit value wins; when it is
  // blank or unset, HOST is the bind address instead, so an install that
  // only ever set HOST keeps binding exactly where it did. Splitting the
  // two matters because HOST also feeds the public-origin fallback below:
  // in a container HOST is 0.0.0.0, which is a fine bind address and a
  // useless origin. The loopback default is the documented one — see
  // .env.example and compose.yaml, which both pin it explicitly.
  APP_BIND_ADDRESS: z
    .string()
    .optional()
    .refine((value) => isBindAddress(value), {
      message:
        "APP_BIND_ADDRESS must be a hostname or IP address (no port or URL); an IPv6 address may be written [::1]",
    }),
  // The externally reachable origin of this installation. Only used where a
  // third party has to be told where to send the browser back to — today, the
  // Google Drive OAuth redirect, which must match a URI registered on the
  // operator's own OAuth client. Required in production (see
  // validateStartupSecrets): without it the Socket.IO origin guard falls back
  // to `http://HOST:PORT`, which is not the origin browsers actually use.
  APP_BASE_URL: z
    .string()
    .default("")
    .refine((value) => isBareOrigin(value), {
      message:
        "APP_BASE_URL must be a bare http(s) origin, without a path, query, fragment, or userinfo — e.g. https://relay.example.com",
    }),
  // One extra browser origin allowed past CORS and the Socket.IO origin guard,
  // in addition to APP_BASE_URL — for an install reached under a second
  // hostname. Optional, and validated as an origin when set; read from here,
  // not from `process.env`, by `src/app.js`.
  EXTRA_ALLOWED_ORIGIN: z
    .string()
    .optional()
    .refine((value) => isBareOrigin(value), {
      message:
        "EXTRA_ALLOWED_ORIGIN must be a bare http(s) origin, without a path, query, fragment, or userinfo — e.g. https://app.example.com",
    }),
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
  //
  // Losing it is the same as rotating it: nothing stored alongside the data
  // can recover the old key, so a database backup restored without this key
  // still cannot decrypt the session. Back it up separately from the database
  // — with the other production secrets, not inside the backup archive — and
  // treat SESSION_SECRET the same way while no dedicated key is set, because
  // then it *is* the WhatsApp key.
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

  // Data stores. These used to be read ad-hoc where they were used, with an
  // unauthenticated `localhost` fallback each time — so a production install
  // that forgot them silently talked to a localhost database that might not
  // even be the intended one. They are validated here, and production refuses
  // to start unless MONGODB_URI and REDIS_HOST were explicitly set (see
  // validateStartupSecrets). Development and test keep the localhost defaults.
  MONGODB_URI: z
    .string()
    .optional()
    .refine(
      (value) => {
        if (!value?.trim()) return true;
        return /^mongodb(\+srv)?:\/\//.test(value.trim());
      },
      { message: "MONGODB_URI must start with mongodb:// or mongodb+srv://" },
    ),
  REDIS_HOST: z.string().default("localhost"),
  REDIS_PORT: z
    .string()
    .default("6379")
    .transform(Number)
    .pipe(z.number().int().min(1).max(65535)),
  REDIS_PASSWORD: z.string().optional(),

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
  TELEGRAM_API_ID: z
    .string()
    .optional()
    .refine((value) => !value || /^\d+$/.test(value.trim()), {
      message: "TELEGRAM_API_ID must be numeric",
    }),
  TELEGRAM_API_HASH: z.string().optional(),

  // Rate limiting
  RATE_LIMIT_WINDOW_MS: z
    .string()
    .default("900000")
    .transform(Number)
    .pipe(z.number().int().min(1000).max(86_400_000)),
  RATE_LIMIT_MAX_REQUESTS: z
    .string()
    .default("100")
    .transform(Number)
    .pipe(z.number().int().min(1).max(100_000)),

  // Queue
  QUEUE_MAX_RETRIES: z
    .string()
    .default("5")
    .transform(Number)
    .pipe(z.number().int().min(0).max(100)),
  QUEUE_RETRY_DELAY_MS: z
    .string()
    .default("5000")
    .transform(Number)
    .pipe(z.number().int().min(0).max(3_600_000)),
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
  MAX_FILE_SIZE_MB: z
    .string()
    .default("50")
    .transform(Number)
    .pipe(z.number().int().min(1).max(10_240)),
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
  MAX_RECONNECT_ATTEMPTS: z
    .string()
    .default("5")
    .transform(Number)
    .pipe(z.number().int().min(0).max(10_000)),
  RECONNECT_BASE_DELAY_MS: z
    .string()
    .default("5000")
    .transform(Number)
    .pipe(z.number().int().min(0).max(3_600_000)),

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
 * Values that are publicly known because they ship in `.env.example`.
 *
 * A length minimum cannot tell a real secret from the example: the example
 * `JWT_SECRET` is over 32 characters and `ADMIN_PASSWORD`'s example clears 8,
 * so copying `.env.example` to `.env` used to boot production with secrets
 * anyone who has read the repository knows. Any value matching here refuses
 * to start, in every environment — in development the fix is to delete the
 * line and let the app generate a secret, not to keep the example.
 */
const PLACEHOLDER_PREFIXES = ["replace-with-", "change-this-", "change-me"];
const PLACEHOLDER_EXACT = new Set([
  "admin123",
  "password",
  "change-this-password",
]);

/** @param {unknown} value @returns {boolean} */
function isPlaceholderSecret(value) {
  if (typeof value !== "string") return false;
  const lowered = value.toLowerCase();
  if (PLACEHOLDER_EXACT.has(lowered)) return true;
  return PLACEHOLDER_PREFIXES.some((prefix) => lowered.startsWith(prefix));
}

/**
 * Checks the schema cannot express: a secret is only as strong as the other
 * secrets it is equal to, and a production install is only as configured as
 * the variables its operator actually set.
 *
 * Runs after either parse path, so it also covers secrets the development
 * fallback substituted — a generated secret never matches the denylist and
 * never equals another generated secret, so the fallback cannot trip it.
 *
 * @param {z.infer<typeof envSchema>} parsed
 */
function validateStartupSecrets(parsed) {
  for (const [name, value] of [
    ["JWT_SECRET", parsed.JWT_SECRET],
    ["SESSION_SECRET", parsed.SESSION_SECRET],
    ["WA_SESSION_ENCRYPTION_KEY", parsed.WA_SESSION_ENCRYPTION_KEY],
    ["ADMIN_PASSWORD", parsed.ADMIN_PASSWORD],
  ]) {
    if (value !== undefined && isPlaceholderSecret(value)) {
      refuseToStart(
        `\nRefusing to start: ${name} is set to a known example/placeholder value.\n` +
          "Generate a real secret — see .env.example for the commands — and set it in .env.\n" +
          "In development or test only, deleting the line lets the app generate one instead.\n",
      );
    }
  }

  // One secret doing two jobs is one compromise doing two jobs: whoever
  // learns the session secret would also hold the JWT signing key.
  if (parsed.JWT_SECRET === parsed.SESSION_SECRET) {
    refuseToStart(
      "\nRefusing to start: JWT_SECRET and SESSION_SECRET must be different values.\n" +
        "Generate two independent secrets — see .env.example.\n",
    );
  }
  // Only the *dedicated* WhatsApp key is checked: when it is unset the
  // fallback to SESSION_SECRET is deliberate, and flagging that would flag
  // every install that never set one. A dedicated key equal to either of the
  // other secrets is not a fallback, it is a copy.
  const waKey = parsed.WA_SESSION_ENCRYPTION_KEY;
  if (
    waKey &&
    (waKey === parsed.JWT_SECRET || waKey === parsed.SESSION_SECRET)
  ) {
    refuseToStart(
      "\nRefusing to start: WA_SESSION_ENCRYPTION_KEY must differ from JWT_SECRET and SESSION_SECRET.\n" +
        "Generate an independent secret — see .env.example.\n",
    );
  }

  if (parsed.NODE_ENV === "production") {
    // Presence is read from `process.env`, not from the parsed value: the
    // schema supplies a localhost default for development, and a default
    // cannot tell "the operator chose this" from "the operator forgot it".
    // An explicit localhost is the operator's own choice and still passes;
    // an unset variable does not.
    const missingInProduction = [];
    if (!process.env.MONGODB_URI?.trim()) {
      missingInProduction.push(
        "MONGODB_URI — set it explicitly; production has no localhost default",
      );
    }
    if (!process.env.REDIS_HOST?.trim()) {
      missingInProduction.push(
        "REDIS_HOST — set it explicitly; production has no localhost default",
      );
    }
    if (!process.env.APP_BASE_URL?.trim()) {
      missingInProduction.push(
        "APP_BASE_URL — the exact public origin, e.g. https://relay.example.com; " +
          "without it the Socket.IO origin guard falls back to http://HOST:PORT",
      );
    }
    if (missingInProduction.length > 0) {
      refuseToStart(
        "\nRefusing to start in production with unset variables:\n" +
          missingInProduction.map((line) => `  - ${line}`).join("\n") +
          "\nSet them in .env — see .env.example.\n",
      );
    }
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

// Placeholder/equality/production-required checks: the schema validates shape
// and ranges, these validate the values against each other and against what
// the operator actually set. See validateStartupSecrets.
validateStartupSecrets(parsedEnv);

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
  // The address the server actually listens on: an explicit
  // APP_BIND_ADDRESS wins, otherwise HOST — so a bare-metal install that
  // only ever set HOST keeps binding exactly where it did. The public-origin
  // fallback below still uses HOST, not this: 0.0.0.0 is a bind address,
  // never an origin a browser can use.
  bindAddress:
    normalizeBindAddress(parsedEnv.APP_BIND_ADDRESS) ?? parsedEnv.HOST,
  // The configured bind address, or `null` when none was set (in which case
  // `bindAddress` above is HOST). Exposed so the listen address can be
  // reported without re-deriving it.
  appBindAddress: normalizeBindAddress(parsedEnv.APP_BIND_ADDRESS) ?? null,
  appBaseUrl:
    parsedEnv.APP_BASE_URL?.replace(/\/+$/, "") ||
    `http://${parsedEnv.HOST}:${parsedEnv.PORT}`,
  // An additional allowed browser origin, if the operator set one; `null`
  // when unset. Read by `src/app.js` for CORS and the Socket.IO origin guard.
  // A lone trailing slash is stripped, so `https://app.example.com/` matches
  // the origin a browser actually sends.
  extraAllowedOrigin:
    parsedEnv.EXTRA_ALLOWED_ORIGIN?.trim().replace(/\/+$/, "") || null,
  trustProxy: parsedEnv.TRUST_PROXY,
  isDev: parsedEnv.NODE_ENV === "development",
  isProd: parsedEnv.NODE_ENV === "production",

  // Data stores. In development/test these are the localhost defaults from
  // the schema; in production the values must have been set explicitly —
  // startup refuses otherwise (see validateStartupSecrets).
  mongodbUri:
    parsedEnv.MONGODB_URI?.trim() || "mongodb://localhost:27017/leviro-relay",
  redis: {
    host: parsedEnv.REDIS_HOST?.trim() || "localhost",
    port: parsedEnv.REDIS_PORT,
    password: parsedEnv.REDIS_PASSWORD?.trim() || undefined,
  },

  // Security
  jwtSecret: parsedEnv.JWT_SECRET,
  sessionSecret: parsedEnv.SESSION_SECRET,
  // The key the WhatsApp credentials are encrypted under, and whether it came
  // from its own variable. The fallback is deliberate: an install that never
  // sets the dedicated key keeps decrypting what it already wrote, and setting
  // it later is the same breaking change as rotating it. Losing or rotating
  // whichever key is in force makes the stored credentials undecryptable and
  // forces a re-pair — back it up separately from the database (see the
  // WA_SESSION_ENCRYPTION_KEY comment in the schema above).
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
