import { jest } from "@jest/globals";

/**
 * The bind address (`APP_BIND_ADDRESS` / `HOST`) and the bare-origin rule
 * for `APP_BASE_URL` / `EXTRA_ALLOWED_ORIGIN` in `src/lib/config.js`.
 *
 * `config.js` runs at import time and refuses to start by throwing (under
 * `NODE_ENV=test`) or exiting (everywhere else), so each case sets the
 * environment, clears the module registry, and imports it fresh. Nothing here
 * touches a real database, server, or credential: the secrets are invented
 * for the test.
 *
 * The split being pinned down: `HOST` used to do two jobs — the address the
 * server listens on, and the hostname the public-origin fallback
 * (`http://HOST:PORT`) is built from. In a container `HOST` is `0.0.0.0`,
 * which is a fine bind address and a useless origin. `APP_BIND_ADDRESS` is
 * the bind address when set; `HOST` is the bind address when it is not, and
 * stays the origin fallback either way.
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
  "APP_BIND_ADDRESS",
  "APP_BASE_URL",
  "EXTRA_ALLOWED_ORIGIN",
  "MONGODB_URI",
  "REDIS_HOST",
  "REDIS_PORT",
  "REDIS_PASSWORD",
];

/** A complete, valid environment: every case starts here and varies one thing. */
const VALID_ENV = {
  NODE_ENV: "test",
  JWT_SECRET: "bind-address-test-jwt-secret-0123456789abcdef",
  SESSION_SECRET: "bind-address-test-session-secret-0123456789abcdef",
  ADMIN_PASSWORD: "bind-address-test-admin-password",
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

describe("APP_BIND_ADDRESS defaults and precedence", () => {
  test("unset: the bind address follows HOST, which defaults to localhost", async () => {
    setEnv({ APP_BIND_ADDRESS: undefined });

    const { config } = await loadConfig();

    expect(config.host).toBe("localhost");
    expect(config.bindAddress).toBe("localhost");
    expect(config.appBindAddress).toBeNull();
  });

  test("a blank value is unset", async () => {
    setEnv({ APP_BIND_ADDRESS: "" });

    const { config } = await loadConfig();

    expect(config.bindAddress).toBe("localhost");
    expect(config.appBindAddress).toBeNull();
  });

  test("a whitespace-only value is unset", async () => {
    setEnv({ APP_BIND_ADDRESS: "   " });

    const { config } = await loadConfig();

    expect(config.bindAddress).toBe("localhost");
    expect(config.appBindAddress).toBeNull();
  });

  test("surrounding whitespace is trimmed", async () => {
    setEnv({ APP_BIND_ADDRESS: "  127.0.0.1  " });

    const { config } = await loadConfig();

    expect(config.bindAddress).toBe("127.0.0.1");
    expect(config.appBindAddress).toBe("127.0.0.1");
  });

  test("an explicit value wins over HOST", async () => {
    setEnv({ HOST: "0.0.0.0", APP_BIND_ADDRESS: "127.0.0.1" });

    const { config } = await loadConfig();

    expect(config.bindAddress).toBe("127.0.0.1");
    expect(config.appBindAddress).toBe("127.0.0.1");
  });

  test("HOST is honoured when APP_BIND_ADDRESS is unset", async () => {
    setEnv({ HOST: "0.0.0.0", APP_BIND_ADDRESS: undefined });

    const { config } = await loadConfig();

    expect(config.bindAddress).toBe("0.0.0.0");
    expect(config.appBindAddress).toBeNull();
  });

  test("a HOST hostname is honoured when APP_BIND_ADDRESS is unset", async () => {
    setEnv({ HOST: "relay.internal", APP_BIND_ADDRESS: undefined });

    const { config } = await loadConfig();

    expect(config.bindAddress).toBe("relay.internal");
  });

  test("appBindAddress exposes the configured value", async () => {
    setEnv({ APP_BIND_ADDRESS: "192.168.1.10" });

    const { config } = await loadConfig();

    expect(config.appBindAddress).toBe("192.168.1.10");
    expect(config.bindAddress).toBe("192.168.1.10");
  });
});

describe("APP_BIND_ADDRESS valid values", () => {
  test.each([
    ["127.0.0.1", "127.0.0.1"],
    ["0.0.0.0", "0.0.0.0"],
    ["localhost", "localhost"],
    ["::1", "::1"],
    ["[::1]", "::1"],
    ["example.com", "example.com"],
    ["relay.internal", "relay.internal"],
    ["2001:db8::1", "2001:db8::1"],
  ])("%s binds as %s", async (value, expected) => {
    setEnv({ APP_BIND_ADDRESS: value });

    const { config } = await loadConfig();

    expect(config.bindAddress).toBe(expected);
    expect(config.appBindAddress).toBe(expected);
  });
});

describe("APP_BIND_ADDRESS invalid values", () => {
  test.each([
    "256.0.0.1",
    "1.2.3.4.5",
    "127.0.0.1:3000",
    "http://127.0.0.1:3000",
    "https://relay.example.com",
    "example.com:3000",
    "127.0.0.1/24",
    "-bad-host-",
    "exa_mple.com",
  ])("%s refuses to start", async (value) => {
    setEnv({ APP_BIND_ADDRESS: value });

    await expect(loadConfig()).rejects.toThrow();
    expect(refusalMessages()).toContain("APP_BIND_ADDRESS");
  });
});

describe("APP_BASE_URL must be a bare origin", () => {
  test.each([
    ["https://relay.example.com", "https://relay.example.com"],
    ["https://relay.example.com/", "https://relay.example.com"],
    ["http://localhost:3000", "http://localhost:3000"],
    ["https://relay.example.com:8443/", "https://relay.example.com:8443"],
    ["  https://relay.example.com/  ", "https://relay.example.com"],
  ])("%s is accepted as %s", async (value, expected) => {
    setEnv({ APP_BASE_URL: value });

    const { config } = await loadConfig();

    expect(config.appBaseUrl).toBe(expected);
  });

  test.each([
    "https://relay.example.com/app",
    "https://relay.example.com/app/",
    "https://relay.example.com?next=/",
    "https://relay.example.com#frag",
    "https://user@relay.example.com",
    "https://relay.example.com//",
  ])("%s refuses to start", async (value) => {
    setEnv({ APP_BASE_URL: value });

    await expect(loadConfig()).rejects.toThrow();
    expect(refusalMessages()).toContain("APP_BASE_URL");
  });
});

describe("EXTRA_ALLOWED_ORIGIN must be a bare origin", () => {
  test.each([
    ["https://app.example.com", "https://app.example.com"],
    ["https://app.example.com/", "https://app.example.com"],
    ["http://localhost:4000", "http://localhost:4000"],
  ])("%s is accepted as %s", async (value, expected) => {
    setEnv({ EXTRA_ALLOWED_ORIGIN: value });

    const { config } = await loadConfig();

    expect(config.extraAllowedOrigin).toBe(expected);
  });

  test.each([
    "https://app.example.com/path",
    "https://app.example.com/?x=1",
    "https://user@app.example.com",
  ])("%s refuses to start", async (value) => {
    setEnv({ EXTRA_ALLOWED_ORIGIN: value });

    await expect(loadConfig()).rejects.toThrow();
    expect(refusalMessages()).toContain("EXTRA_ALLOWED_ORIGIN");
  });
});

describe("HOST backward compatibility", () => {
  test.each([
    ["  localhost  ", "localhost", "http://localhost:3000"],
    ["::1", "::1", "http://[::1]:3000"],
    ["[::1]", "::1", "http://[::1]:3000"],
  ])(
    "%s is normalized for binding and the origin",
    async (value, host, origin) => {
      setEnv({ HOST: value });

      const { config } = await loadConfig();

      expect(config.host).toBe(host);
      expect(config.bindAddress).toBe(host);
      expect(config.appBaseUrl).toBe(origin);
      expect(new URL(config.appBaseUrl).origin).toBe(origin);
    },
  );

  test.each([
    "",
    "   ",
    "https://relay.example.com",
    "localhost:3000",
    "127.0.0.1/24",
    "256.0.0.1",
    "-bad-host-",
  ])("%s is rejected before the server starts", async (value) => {
    setEnv({ HOST: value });

    await expect(loadConfig()).rejects.toThrow();
    expect(refusalMessages()).toContain("HOST");
    expect(refusalMessages()).toContain("APP_BASE_URL");
  });

  test("the APP_BASE_URL fallback still uses HOST, not APP_BIND_ADDRESS", async () => {
    setEnv({
      HOST: "relay.internal",
      APP_BIND_ADDRESS: "0.0.0.0",
      APP_BASE_URL: undefined,
    });

    const { config } = await loadConfig();

    expect(config.bindAddress).toBe("0.0.0.0");
    expect(config.appBaseUrl).toBe("http://relay.internal:3000");
  });

  test("no key rotation: the WhatsApp key still falls back to SESSION_SECRET", async () => {
    setEnv({ WA_SESSION_ENCRYPTION_KEY: undefined });

    const { config } = await loadConfig();

    expect(config.waSessionEncryptionKey).toBe(
      "bind-address-test-session-secret-0123456789abcdef",
    );
    expect(config.waSessionKeyIsDedicated).toBe(false);
  });
});
