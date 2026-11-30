import { jest } from "@jest/globals";

/**
 * Startup security gates in `src/lib/config.js`.
 *
 * `config.js` runs at import time and refuses to start by throwing (under
 * `NODE_ENV=test`) or exiting (everywhere else), so each case sets the
 * environment, clears the module registry, and imports it fresh. Nothing here
 * touches a real database, server, or credential: the secrets are invented
 * for the test and the "production" cases run with `process.exit` mocked.
 */

const MANAGED_ENV_VARS = [
  "NODE_ENV",
  "JWT_SECRET",
  "SESSION_SECRET",
  "WA_SESSION_ENCRYPTION_KEY",
  "ADMIN_PASSWORD",
  "ADMIN_USERNAME",
  "PORT",
  "HOST",
  "APP_BASE_URL",
  "EXTRA_ALLOWED_ORIGIN",
  "MONGODB_URI",
  "REDIS_HOST",
  "REDIS_PORT",
  "REDIS_PASSWORD",
  "RATE_LIMIT_WINDOW_MS",
  "RATE_LIMIT_MAX_REQUESTS",
  "QUEUE_MAX_RETRIES",
  "QUEUE_RETRY_DELAY_MS",
  "MAX_FILE_SIZE_MB",
  "MAX_RECONNECT_ATTEMPTS",
  "RECONNECT_BASE_DELAY_MS",
  "TELEGRAM_API_ID",
];

/** A complete, valid environment: every case starts here and varies one thing. */
const VALID_ENV = {
  NODE_ENV: "test",
  JWT_SECRET: `jwt-${"a".repeat(60)}`,
  SESSION_SECRET: `session-${"b".repeat(56)}`,
  ADMIN_PASSWORD: "correct horse battery staple",
  ADMIN_USERNAME: "admin",
  PORT: "3000",
  HOST: "localhost",
  APP_BASE_URL: "",
  MONGODB_URI: "mongodb://localhost:27017/leviro-relay",
  REDIS_HOST: "localhost",
  REDIS_PORT: "6379",
};

let savedEnv;

beforeEach(() => {
  savedEnv = {};
  for (const key of MANAGED_ENV_VARS) savedEnv[key] = process.env[key];
  // The module logs every refusal; that output is the behaviour being
  // asserted in places, not noise to scroll past.
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(process, "exit").mockImplementation((code) => {
    throw new Error(`process.exit(${code})`);
  });
});

afterEach(() => {
  for (const key of MANAGED_ENV_VARS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  jest.restoreAllMocks();
  jest.resetModules();
});

/**
 * Replace the environment with the valid baseline plus `overrides`. An
 * override of `undefined` deletes the variable, which is how "unset" is
 * spelled in a case.
 *
 * @param {Record<string, string | undefined>} [overrides]
 */
function setEnv(overrides = {}) {
  for (const key of MANAGED_ENV_VARS) delete process.env[key];
  for (const [key, value] of Object.entries({ ...VALID_ENV, ...overrides })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

/** @returns {Promise<import("../src/lib/config.js")>} */
async function loadConfig() {
  jest.resetModules();
  return import("../src/lib/config.js");
}

/** The refusal message `refuseToStart` printed before exiting/throwing. */
function refusalMessages() {
  return jest
    .mocked(console.error)
    .mock.calls.flat()
    .map((arg) => String(arg))
    .join("\n");
}

describe("placeholder secrets", () => {
  test.each([
    ["JWT_SECRET", "replace-with-at-least-32-random-characters-jwt"],
    ["SESSION_SECRET", "replace-with-a-different-32-character-secret"],
    [
      "WA_SESSION_ENCRYPTION_KEY",
      "replace-with-at-least-32-random-characters-wa-session",
    ],
    ["ADMIN_PASSWORD", "change-this-password"],
  ])("%s refuses its .env.example placeholder", async (name, value) => {
    setEnv({ [name]: value });

    await expect(loadConfig()).rejects.toThrow(/placeholder/);
    expect(refusalMessages()).toContain(name);
  });

  test("the denylist is case-insensitive", async () => {
    setEnv({ JWT_SECRET: "REPLACE-WITH-AT-LEAST-32-RANDOM-CHARACTERS-JWT" });

    await expect(loadConfig()).rejects.toThrow(/placeholder/);
  });

  test("a change-me- prefix is a placeholder too", async () => {
    setEnv({ SESSION_SECRET: "change-me-before-you-deploy-this-please" });

    await expect(loadConfig()).rejects.toThrow(/placeholder/);
  });

  test("admin123 is a placeholder even though it clears the length minimum", async () => {
    setEnv({ ADMIN_PASSWORD: "Admin123" });

    await expect(loadConfig()).rejects.toThrow(/placeholder/);
  });

  test("the .env.example values, as shipped, refuse to start", async () => {
    // The file's own values, copied verbatim — the shape the denylist exists
    // for. If this case ever passes, the example has drifted past the check.
    setEnv({
      JWT_SECRET: "replace-with-at-least-32-random-characters-jwt",
      SESSION_SECRET: "replace-with-a-different-32-character-secret",
      WA_SESSION_ENCRYPTION_KEY:
        "replace-with-at-least-32-random-characters-wa-session",
      ADMIN_PASSWORD: "change-this-password",
    });

    await expect(loadConfig()).rejects.toThrow(/placeholder/);
  });
});

describe("secret equality", () => {
  test("JWT_SECRET equal to SESSION_SECRET refuses to start", async () => {
    setEnv({ SESSION_SECRET: VALID_ENV.JWT_SECRET });

    await expect(loadConfig()).rejects.toThrow(/must be different/);
  });

  test("a dedicated WhatsApp key equal to JWT_SECRET refuses to start", async () => {
    setEnv({ WA_SESSION_ENCRYPTION_KEY: VALID_ENV.JWT_SECRET });

    await expect(loadConfig()).rejects.toThrow(/must differ/);
  });

  test("a dedicated WhatsApp key equal to SESSION_SECRET refuses to start", async () => {
    setEnv({ WA_SESSION_ENCRYPTION_KEY: VALID_ENV.SESSION_SECRET });

    await expect(loadConfig()).rejects.toThrow(/must differ/);
  });

  test("an unset WhatsApp key still falls back to SESSION_SECRET", async () => {
    setEnv({ WA_SESSION_ENCRYPTION_KEY: undefined });

    const { config } = await loadConfig();

    expect(config.waSessionEncryptionKey).toBe(VALID_ENV.SESSION_SECRET);
    expect(config.waSessionKeyIsDedicated).toBe(false);
  });

  test("a distinct dedicated WhatsApp key is used as-is", async () => {
    const dedicated = `wa-${"c".repeat(60)}`;
    setEnv({ WA_SESSION_ENCRYPTION_KEY: dedicated });

    const { config } = await loadConfig();

    expect(config.waSessionEncryptionKey).toBe(dedicated);
    expect(config.waSessionKeyIsDedicated).toBe(true);
  });
});

describe("numeric ranges", () => {
  test.each([
    ["PORT", "abc"],
    ["PORT", "0"],
    ["PORT", "65536"],
    ["PORT", "3000.5"],
    ["RATE_LIMIT_WINDOW_MS", "abc"],
    ["RATE_LIMIT_WINDOW_MS", "0"],
    ["RATE_LIMIT_MAX_REQUESTS", "abc"],
    ["RATE_LIMIT_MAX_REQUESTS", "0"],
    ["QUEUE_MAX_RETRIES", "1.5"],
    ["QUEUE_RETRY_DELAY_MS", "-1"],
    ["MAX_FILE_SIZE_MB", "-1"],
    ["MAX_FILE_SIZE_MB", "abc"],
    ["MAX_RECONNECT_ATTEMPTS", "abc"],
    ["RECONNECT_BASE_DELAY_MS", "-5"],
    ["REDIS_PORT", "abc"],
    ["REDIS_PORT", "70000"],
  ])(
    "%s=%s refuses to start instead of passing NaN through",
    async (name, value) => {
      setEnv({ [name]: value });

      await expect(loadConfig()).rejects.toThrow();
    },
  );

  test("in-range numerics load", async () => {
    setEnv({
      PORT: "3000",
      RATE_LIMIT_WINDOW_MS: "900000",
      RATE_LIMIT_MAX_REQUESTS: "100",
      QUEUE_MAX_RETRIES: "5",
      MAX_FILE_SIZE_MB: "50",
      REDIS_PORT: "6379",
    });

    const { config } = await loadConfig();

    expect(config.port).toBe(3000);
    expect(config.rateLimit.windowMs).toBe(900000);
    expect(config.rateLimit.maxRequests).toBe(100);
    expect(config.queue.maxRetries).toBe(5);
    expect(config.upload.maxFileSizeMb).toBe(50);
    expect(config.redis.port).toBe(6379);
  });
});

describe("NODE_ENV", () => {
  test("unset NODE_ENV with no secrets refuses to start rather than guessing", async () => {
    setEnv({
      NODE_ENV: undefined,
      JWT_SECRET: undefined,
      SESSION_SECRET: undefined,
      ADMIN_PASSWORD: undefined,
    });

    await expect(loadConfig()).rejects.toThrow("process.exit(1)");
    expect(refusalMessages()).toMatch(/invalid environment/);
  });

  test("an invalid NODE_ENV refuses to start", async () => {
    setEnv({ NODE_ENV: "staging" });

    await expect(loadConfig()).rejects.toThrow("process.exit(1)");
    expect(refusalMessages()).toMatch(/invalid environment/);
  });
});

describe("production-required values", () => {
  const PRODUCTION_ENV = {
    NODE_ENV: "production",
    MONGODB_URI: "mongodb://mongodb:27017/leviro-relay",
    REDIS_HOST: "redis",
    APP_BASE_URL: "https://relay.example.com",
  };

  test("production with everything set starts", async () => {
    setEnv(PRODUCTION_ENV);

    const { config } = await loadConfig();

    expect(config.nodeEnv).toBe("production");
    expect(config.isProd).toBe(true);
    expect(config.mongodbUri).toBe("mongodb://mongodb:27017/leviro-relay");
    expect(config.redis.host).toBe("redis");
    expect(config.appBaseUrl).toBe("https://relay.example.com");
  });

  test.each([
    ["MONGODB_URI", { MONGODB_URI: undefined }],
    ["REDIS_HOST", { REDIS_HOST: undefined }],
    ["APP_BASE_URL", { APP_BASE_URL: undefined }],
  ])("production without %s refuses to start", async (name, override) => {
    setEnv({ ...PRODUCTION_ENV, ...override });

    await expect(loadConfig()).rejects.toThrow("process.exit(1)");
    expect(refusalMessages()).toContain(name);
  });
});

describe("host and origins", () => {
  test("HOST defaults to localhost and is honoured when set", async () => {
    setEnv({ HOST: undefined });
    expect((await loadConfig()).config.host).toBe("localhost");

    setEnv({ HOST: "0.0.0.0" });
    expect((await loadConfig()).config.host).toBe("0.0.0.0");
  });

  test("APP_BASE_URL must be an http(s) URL when set", async () => {
    setEnv({ APP_BASE_URL: "notaurl" });
    await expect(loadConfig()).rejects.toThrow();

    setEnv({ APP_BASE_URL: "https://relay.example.com/" });
    expect((await loadConfig()).config.appBaseUrl).toBe(
      "https://relay.example.com",
    );
  });

  test("EXTRA_ALLOWED_ORIGIN is optional, validated, and exposed on config", async () => {
    setEnv({ EXTRA_ALLOWED_ORIGIN: undefined });
    expect((await loadConfig()).config.extraAllowedOrigin).toBeNull();

    setEnv({ EXTRA_ALLOWED_ORIGIN: "not-a-url" });
    await expect(loadConfig()).rejects.toThrow();

    setEnv({ EXTRA_ALLOWED_ORIGIN: "https://app.example.com" });
    expect((await loadConfig()).config.extraAllowedOrigin).toBe(
      "https://app.example.com",
    );
  });

  test("MONGODB_URI must be a mongodb:// URL when set", async () => {
    setEnv({ MONGODB_URI: "postgres://localhost:5432/leviro-relay" });

    await expect(loadConfig()).rejects.toThrow();
    expect(refusalMessages()).toContain("MONGODB_URI");
  });

  test("TELEGRAM_API_ID must be numeric when set", async () => {
    setEnv({ TELEGRAM_API_ID: "not-a-number" });
    await expect(loadConfig()).rejects.toThrow();

    setEnv({ TELEGRAM_API_ID: "123456" });
    expect((await loadConfig()).config.telegram.apiId).toBe(123456);
  });
});
