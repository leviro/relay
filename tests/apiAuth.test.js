import { jest } from "@jest/globals";

const validateToken = jest.fn();
const incrementTokenUsage = jest.fn();

jest.unstable_mockModule("../src/services/apiTokens.js", () => ({
  validateToken,
  incrementTokenUsage,
}));

jest.unstable_mockModule("../src/lib/logger.js", () => ({
  logger: { error: jest.fn() },
}));

const { requireApiKey } = await import("../src/middleware/apiAuth.js");
const { ApiErrorCodes } = await import("../src/middleware/apiResponse.js");

function request(apiKey = "wask_test", origin = null) {
  return {
    apiToken: null,
    ip: "127.0.0.1",
    header: jest.fn(() => apiKey),
    get: jest.fn(() => origin),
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

  it("uses the browser Origin and accounts for a valid request", async () => {
    const token = { id: "token-1", rateLimit: 10 };
    validateToken.mockResolvedValue(token);
    incrementTokenUsage.mockResolvedValue();
    const req = request("wask_valid", "https://scheduler.example.com");
    const res = response();
    const next = jest.fn();

    await requireApiKey(req, res, next);

    expect(validateToken).toHaveBeenCalledWith(
      "wask_valid",
      "https://scheduler.example.com",
    );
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
