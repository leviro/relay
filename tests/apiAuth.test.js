import { jest } from "@jest/globals";

const validateToken = jest.fn();
const incrementTokenUsage = jest.fn();

jest.unstable_mockModule("../src/services/apiTokens.js", () => ({
  validateToken,
  incrementTokenUsage,
}));

jest.unstable_mockModule("../src/lib/logger.js", () => ({
  logger: { error: jest.fn() },
  createLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

// The per-key counter lives in Redis now. Stub it with a real in-test counter
// so the middleware's own limit behaviour is still exercised.
const hits = new Map();
const countHit = jest.fn(async (name, key) => {
  if (countHit.failing) throw new Error("Redis is unreachable");
  const id = `${name}:${key}`;
  const next = (hits.get(id) ?? 0) + 1;
  hits.set(id, next);
  return next;
});
jest.unstable_mockModule("../src/middleware/rateLimitStore.js", () => ({
  countHit,
  createRateLimitStore: () => ({}),
}));

const { requireApiKey } = await import("../src/middleware/apiAuth.js");
const { ApiErrorCodes } = await import("../src/middleware/apiResponse.js");

function request(apiKey = "wask_test", ip = "127.0.0.1") {
  return {
    apiToken: null,
    ip,
    header: jest.fn(() => apiKey),
    get: jest.fn(() => null),
  };
}

function response() {
  return {
    apiError: jest.fn((...args) => args),
  };
}

describe("API key middleware", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    hits.clear();
    countHit.failing = false;
  });

  it("awaits token validation and rejects an invalid key", async () => {
    validateToken.mockResolvedValue(null);
    const req = request("wask_invalid");
    const res = response();
    const next = jest.fn();

    await requireApiKey(req, res, next);

    expect(validateToken).toHaveBeenCalledWith("wask_invalid", "127.0.0.1");
    expect(res.apiError).toHaveBeenCalledWith(
      ApiErrorCodes.UNAUTHORIZED,
      "Invalid or expired API key",
      401,
    );
    expect(incrementTokenUsage).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it("validates against the client address, not a caller-set header", async () => {
    // Origin is set by whoever makes the request, so it cannot restrict a
    // server-side key — the address the network reports is what gets checked.
    const token = { id: "token-1", rateLimit: 10 };
    validateToken.mockResolvedValue(token);
    incrementTokenUsage.mockResolvedValue();
    const req = request("wask_valid", "203.0.113.42");
    const res = response();
    const next = jest.fn();

    await requireApiKey(req, res, next);

    expect(validateToken).toHaveBeenCalledWith("wask_valid", "203.0.113.42");
    expect(req.get).not.toHaveBeenCalled();
    expect(incrementTokenUsage).toHaveBeenCalledWith("token-1");
    expect(req.apiToken).toBe(token);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.apiError).not.toHaveBeenCalled();
  });

  it("enforces the stored camelCase rate limit", async () => {
    const token = { id: "token-rate-limit", rateLimit: 1 };
    validateToken.mockResolvedValue(token);
    incrementTokenUsage.mockResolvedValue();
    const firstResponse = response();
    const secondResponse = response();

    await requireApiKey(request(), firstResponse, jest.fn());
    await requireApiKey(request(), secondResponse, jest.fn());

    expect(secondResponse.apiError).toHaveBeenCalledWith(
      ApiErrorCodes.RATE_LIMITED,
      "Rate limit exceeded",
      429,
      { limit: 1, window: "1m" },
    );
    expect(incrementTokenUsage).toHaveBeenCalledTimes(1);
  });

  it("keeps serving when the rate-limit counter is unreachable", async () => {
    // The limit shapes usage; it does not authenticate. `validateToken` has
    // already run, so a Redis blip must not become a total API outage.
    countHit.failing = true;
    validateToken.mockResolvedValue({ id: "token-2", rateLimit: 1 });
    incrementTokenUsage.mockResolvedValue();
    const res = response();
    const next = jest.fn();

    await requireApiKey(request(), res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.apiError).not.toHaveBeenCalled();
  });

  it("fails closed when token storage is unavailable", async () => {
    validateToken.mockRejectedValue(new Error("database unavailable"));
    const res = response();
    const next = jest.fn();

    await requireApiKey(request(), res, next);

    expect(res.apiError).toHaveBeenCalledWith(
      ApiErrorCodes.INTERNAL_ERROR,
      "API authentication failed",
      500,
      "database unavailable",
    );
    expect(next).not.toHaveBeenCalled();
  });
});
