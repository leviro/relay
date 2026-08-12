/**
 * API Tokens Service Tests (MongoDB version)
 */

import { jest } from "@jest/globals";

// Mock the models BEFORE starting any imports
jest.unstable_mockModule("../src/models/ApiKey.js", () => ({
  ApiKey: {
    create: jest.fn(),
    findOne: jest.fn(),
    findById: jest.fn(),
    find: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn(),
    deleteOne: jest.fn(),
  },
}));

// Mock Logger
jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

// Dynamic imports
const { default: apiTokens } = await import("../src/services/apiTokens.js");
const { ApiKey } = await import("../src/models/ApiKey.js");

/**
 * `validateToken` now claims a unit of the lifetime quota in the same
 * operation that authenticates, so every success path has to answer the
 * conditional update as well as the lookup.
 *
 * @param {object|null} result what the update matched, or null for "no quota"
 */
function claimReturns(result) {
  ApiKey.findOneAndUpdate.mockReturnValue({
    lean: jest.fn().mockResolvedValue(result),
  });
}

describe("API Tokens Service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("createToken", () => {
    it("should create a new token with correct hash", async () => {
      const mockDoc = {
        _id: "mock_id",
        toString: () => "mock_id",
      };
      ApiKey.create.mockResolvedValue(mockDoc);

      const tokenData = await apiTokens.createToken({
        name: "Test Token",
        createdBy: "user123",
      });

      expect(tokenData.token).toMatch(/^wask_[a-f0-9]{64}$/);
      expect(ApiKey.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Test Token",
          createdBy: "user123",
          keyHash: expect.any(String),
        }),
      );
    });
  });

  describe("validateToken", () => {
    it("should return null for invalid token prefix", async () => {
      const result = await apiTokens.validateToken("invalid_prefix_123");
      expect(result).toBeNull();
    });

    it("should validate a correct token", async () => {
      const mockKey = {
        _id: "mock_id",
        keyHash: "hashed_value",
        isActive: true,
        expiresAt: null,
        maxRequests: null,
        usageCount: 0,
      };

      ApiKey.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockKey),
      });
      claimReturns({ ...mockKey, usageCount: 1 });

      const result = await apiTokens.validateToken("wask_test123");

      expect(result).toMatchObject({ isActive: true });
      expect(ApiKey.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ isActive: true }),
      );
      // Authentication and the quota claim are one operation.
      expect(ApiKey.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ keyHash: expect.any(String) }),
        expect.objectContaining({ $inc: { usageCount: 1 } }),
        expect.anything(),
      );
    });

    it("should reject expired token", async () => {
      const mockKey = {
        _id: "mock_id",
        isActive: true,
        expiresAt: new Date(Date.now() - 10000), // expired
      };
      ApiKey.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockKey),
      });

      const result = await apiTokens.validateToken("wask_test123");
      expect(result).toBeNull();
    });

    it("should reject token over usage limit", async () => {
      const mockKey = {
        _id: "mock_id",
        isActive: true,
        maxRequests: 100,
        usageCount: 100, // limit reached
      };
      ApiKey.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockKey),
      });

      const result = await apiTokens.validateToken("wask_test123");
      expect(result).toBeNull();
    });

    it("refuses when a concurrent request spent the last of the quota", async () => {
      // The read said there was one left; by the time the conditional update
      // ran there was not. Before, both requests would have been served — the
      // check and the increment were separate operations.
      ApiKey.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: "mock_id",
          isActive: true,
          expiresAt: null,
          maxRequests: 100,
          usageCount: 99,
        }),
      });
      claimReturns(null);

      await expect(apiTokens.validateToken("wask_test123")).resolves.toBeNull();
    });

    it("should enforce the IP allowlist", async () => {
      // The old check compared the Origin header, which the caller sets — so a
      // stolen key used from curl passed it. The address comes from the
      // network instead.
      const mockKey = {
        _id: "mock_id",
        isActive: true,
        expiresAt: null,
        maxRequests: null,
        usageCount: 0,
        allowedIps: ["203.0.113.0/24"],
      };
      ApiKey.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockKey),
      });
      claimReturns({ ...mockKey, usageCount: 1 });

      await expect(
        apiTokens.validateToken("wask_test123", "198.51.100.9"),
      ).resolves.toBeNull();
      // A refused address must not have cost its owner a request.
      expect(ApiKey.findOneAndUpdate).not.toHaveBeenCalled();
      await expect(
        apiTokens.validateToken("wask_test123", "203.0.113.42"),
      ).resolves.toMatchObject({ id: "mock_id" });
      // IPv4 arriving as IPv4-mapped IPv6, which is what Node reports on a
      // dual-stack listener.
      await expect(
        apiTokens.validateToken("wask_test123", "::ffff:203.0.113.42"),
      ).resolves.toMatchObject({ id: "mock_id" });
    });
  });
});
