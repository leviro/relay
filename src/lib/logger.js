/**
 * Logger Module
 *
 * Centralized logging using Pino with:
 * - Log rotation
 * - Sensitive data redaction
 * - Proper error serialization
 * - File and console output
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pino from "pino";
import { config } from "./config.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "../..");
const LOGS_DIR = path.join(PROJECT_ROOT, "logs");

// Ensure logs directory exists
if (!fs.existsSync(LOGS_DIR)) {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
}

/**
 * Sensitive data patterns to redact
 */
const SENSITIVE_PATTERNS = {
  // JWT tokens
  jwt: /eyJ[A-Za-z0-9-_]+\.eyJ[A-Za-z0-9-_]+\.[A-Za-z0-9-_.+/=]*/g,
  // API keys and tokens
  apiKey: /(?:api[_-]?key|token|secret|password)["\s:=]+([A-Za-z0-9-_]{20,})/gi,
  // Phone numbers (international format)
  phone: /\+?\d{10,15}/g,
  // Email addresses
  email: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
  // Credit card numbers
  creditCard: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g,
  // Authorization headers
  authHeader: /Bearer\s+[A-Za-z0-9-_.+/=]+/gi,
};

/**
 * Hash sensitive data for logging
 */
function hashForLog(str) {
  if (!str || typeof str !== "string") return str;
  return crypto.createHash("sha256").update(str).digest("hex").substring(0, 12);
}

/**
 * Redact sensitive data from strings
 */
function redactSensitiveData(obj) {
  if (typeof obj === "string") {
    let redacted = obj;

    // Redact JWT tokens
    redacted = redacted.replace(SENSITIVE_PATTERNS.jwt, (match) => {
      return `[JWT:${hashForLog(match)}]`;
    });

    // Redact API keys and tokens
    redacted = redacted.replace(SENSITIVE_PATTERNS.apiKey, (match, token) => {
      return match.replace(token, `[REDACTED:${hashForLog(token)}]`);
    });

    // Redact phone numbers (keep last 4 digits)
    redacted = redacted.replace(SENSITIVE_PATTERNS.phone, (match) => {
      if (match.length > 4) {
        return `***${match.slice(-4)}`;
      }
      return "***";
    });

    // Redact emails (keep domain)
    redacted = redacted.replace(SENSITIVE_PATTERNS.email, (match) => {
      const [, domain] = match.split("@");
      return `***@${domain}`;
    });

    // Redact credit cards
    redacted = redacted.replace(
      SENSITIVE_PATTERNS.creditCard,
      "****-****-****-****",
    );

    // Redact Authorization headers
    redacted = redacted.replace(SENSITIVE_PATTERNS.authHeader, (match) => {
      return `Bearer [REDACTED:${hashForLog(match)}]`;
    });

    return redacted;
  }

  if (Array.isArray(obj)) {
    return obj.map(redactSensitiveData);
  }

  if (obj && typeof obj === "object") {
    const redacted = {};
    for (const [key, value] of Object.entries(obj)) {
      // Redact known sensitive keys
      if (/password|secret|token|key|auth|credential/i.test(key)) {
        redacted[key] = value
          ? `[REDACTED:${hashForLog(String(value))}]`
          : value;
      } else {
        redacted[key] = redactSensitiveData(value);
      }
    }
    return redacted;
  }

  return obj;
}

/**
 * Custom serializer for errors that shows full error details
 */
function errorSerializer(err) {
  if (!err) {
    return err;
  }

  // Handle strings
  if (typeof err === "string") {
    return { type: "String", message: err };
  }

  // Handle non-objects (numbers, booleans, etc.)
  if (typeof err !== "object") {
    return { type: typeof err, value: String(err) };
  }

  // Check if it's an actual Error instance
  const isError = err instanceof Error;

  const serialized = {
    type: isError ? err.constructor?.name || "Error" : "Object",
    message: err.message,
    stack: err.stack,
  };

  // Include all enumerable properties
  for (const key of Object.getOwnPropertyNames(err)) {
    if (key !== "constructor" && !(key in serialized)) {
      serialized[key] = err[key];
    }
  }

  // If message is missing, try to generate one
  if (!serialized.message) {
    if (isError) {
      serialized.message = "An unknown error occurred";
    } else {
      // For plain objects, show content summary
      const keys = Object.keys(err);
      if (keys.length === 0) {
        serialized.message = "Empty error object";
      } else {
        serialized.message = `Error object with keys: ${keys.join(", ")}`;
      }
    }
  }

  // Ensure message is not stringified JSON in a weird way
  if (serialized.message === "{}") {
    serialized.message = "Empty error object (stringified)";
  }

  // Redact sensitive data from error
  return redactSensitiveData(serialized);
}

/**
 * Custom serializer for requests
 */
function reqSerializer(req) {
  if (!req) return req;

  return {
    method: req.method,
    url: req.url,
    path: req.path,
    // Redact sensitive headers
    headers: redactSensitiveData({
      "user-agent": req.headers?.["user-agent"],
      "content-type": req.headers?.["content-type"],
      accept: req.headers?.accept,
    }),
    remoteAddress: req.ip || req.socket?.remoteAddress,
    remotePort: req.socket?.remotePort,
  };
}

/**
 * Create multi-stream logger
 */
const streams = [];

// Production: Write to files
if (!config.isDev) {
  // All logs (info and above) - using pino.destination for rotation
  streams.push({
    level: "info",
    stream: pino.destination({
      dest: path.join(LOGS_DIR, "app.log"),
      sync: false, // Async for better performance
      mkdir: true,
    }),
  });

  // Error logs only
  streams.push({
    level: "error",
    stream: pino.destination({
      dest: path.join(LOGS_DIR, "error.log"),
      sync: false,
      mkdir: true,
    }),
  });

  // Also output to console in production (for Docker/systemd)
  streams.push({
    level: config.logLevel,
    stream: process.stdout,
  });
} else {
  // Development: Pretty print to console
  streams.push({
    level: config.logLevel,
    stream: pino.transport({
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "SYS:standard",
        ignore: "pid,hostname",
      },
    }),
  });
}

// Create logger instance
export const logger = pino(
  {
    level: config.logLevel,
    serializers: {
      err: errorSerializer,
      error: errorSerializer,
      req: reqSerializer,
      res: pino.stdSerializers.res,
    },
    base: {
      pid: false,
      env: config.nodeEnv,
    },
    timestamp: () => `,"time":"${new Date().toISOString()}"`,
    // Redact sensitive data from all log messages
    formatters: {
      log(object) {
        return redactSensitiveData(object);
      },
    },
  },
  pino.multistream(streams),
);

/**
 * Create child loggers for different modules
 */
export const createLogger = (module) => {
  return logger.child({ module });
};

/**
 * Helper to log errors with full details
 * Usage: logger.error({ err: error }, 'Error message')
 */
export function logError(logger, error, message = "An error occurred") {
  if (error instanceof Error) {
    logger.error({ err: error }, message);
  } else {
    logger.error({ error }, message);
  }
}

/**
 * Get logs directory path
 */
export function getLogsDir() {
  return LOGS_DIR;
}

/**
 * Clean old log files (older than 30 days)
 */
export function cleanOldLogs(daysToKeep = 30) {
  try {
    const files = fs.readdirSync(LOGS_DIR);
    const now = Date.now();
    const maxAge = daysToKeep * 24 * 60 * 60 * 1000;

    let cleaned = 0;
    for (const file of files) {
      const filePath = path.join(LOGS_DIR, file);
      const stats = fs.statSync(filePath);

      if (now - stats.mtime.getTime() > maxAge) {
        fs.unlinkSync(filePath);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      logger.info(`Cleaned ${cleaned} old log files`);
    }
  } catch (error) {
    logger.error({ err: error }, "Failed to clean old logs");
  }
}

export default logger;
