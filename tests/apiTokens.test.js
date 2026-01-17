/**
 * API Tokens Service Tests
 */

import { jest } from "@jest/globals";

// Define mocks before imports
const mockRun = jest
  .fn()
  .mockImplementation(() => ({ lastInsertRowid: 1, changes: 1 }));
const mockGet = jest.fn();
const mockAll = jest.fn();
const mockPrepare = jest.fn().mockImplementation(() => ({
  run: mockRun,
  get: mockGet,
  all: mockAll,
}));

// Mock database module
jest.unstable_mockModule("../src/database/index.js", () => ({
  getDb: jest.fn().mockReturnValue({
    prepare: mockPrepare,
  }),
  initDatabase: jest.fn(),
  closeDatabase: jest.fn(),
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
const { getDb } = await import("../src/database/index.js");

describe("API Tokens Service", () => {
  let db;

  beforeEach(() => {
    jest.clearAllMocks();
    db = getDb();
  });

  describe("createToken", () => {
    it("should create a new token with correct hash", () => {
      const tokenData = apiTokens.createToken({
        name: "Test Token",
        createdBy: 1,
      });

      expect(tokenData.token).toMatch(/^wask_[a-f0-9]{64}$/); // 32 bytes hex = 64 chars
      expect(db.prepare).toHaveBeenCalledWith(
        expect.stringContaining("INSERT INTO api_keys"),
      );
    });
  });

  describe("validateToken", () => {
    it("should return null for invalid token prefix", () => {
      const result = apiTokens.validateToken("invalid_prefix_123");
      expect(result).toBeNull();
    });

    it("should validate a correct token", () => {
      // Mock DB finding the key
      const mockKey = {
        id: 1,
        key_hash: "hashed_value",
        is_active: 1,
        expires_at: null,
        max_requests: null,
        allowed_origins: null,
      };

      mockGet.mockReturnValueOnce(mockKey); // Use Once or implementation for specific tests

      const result = apiTokens.validateToken("wask_test123");

      expect(result).toEqual(mockKey);
      expect(db.prepare).toHaveBeenCalledWith(
        expect.stringContaining("SELECT * FROM api_keys"),
      );
    });

    it("should reject expired token", () => {
      const mockKey = {
        id: 1,
        is_active: 1,
        expires_at: new Date(Date.now() - 10000).toISOString(), // expired
      };
      mockGet.mockReturnValueOnce(mockKey);

      const result = apiTokens.validateToken("wask_test123");
      expect(result).toBeNull();
    });

    it("should reject token over usage limit", () => {
      const mockKey = {
        id: 1,
        is_active: 1,
        max_requests: 100,
        usage_count: 100, // limit reached
      };
      mockGet.mockReturnValueOnce(mockKey);

      const result = apiTokens.validateToken("wask_test123");
      expect(result).toBeNull();
    });

    it("should validate origin if restricted", () => {
      const mockKey = {
        id: 1,
        is_active: 1,
        allowed_origins: JSON.stringify(["127.0.0.1", "example.com"]),
      };
      mockGet.mockReturnValue(mockKey);

      // Match
      expect(apiTokens.validateToken("wask_test123", "127.0.0.1")).toEqual(
        mockKey,
      );

      // Mismatch
      expect(apiTokens.validateToken("wask_test123", "192.168.1.1")).toBeNull();
    });
  });
});
