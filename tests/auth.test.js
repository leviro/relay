/**
 * Authentication Tests
 */

import {
  generateToken,
  hashPassword,
  verifyPassword,
  verifyToken,
} from "../src/services/auth.js";

describe("Authentication Service", () => {
  describe("Password Hashing", () => {
    it("should hash a password", async () => {
      const password = "testpassword123";
      const hash = await hashPassword(password);

      expect(hash).toBeDefined();
      expect(hash).not.toBe(password);
      expect(hash.startsWith("$argon2")).toBe(true);
    });

    it("should verify correct password", async () => {
      const password = "testpassword123";
      const hash = await hashPassword(password);

      const isValid = await verifyPassword(password, hash);
      expect(isValid).toBe(true);
    });

    it("should reject incorrect password", async () => {
      const password = "testpassword123";
      const wrongPassword = "wrongpassword";
      const hash = await hashPassword(password);

      const isValid = await verifyPassword(wrongPassword, hash);
      expect(isValid).toBe(false);
    });

    it("should generate different hashes for same password", async () => {
      const password = "testpassword123";
      const hash1 = await hashPassword(password);
      const hash2 = await hashPassword(password);

      expect(hash1).not.toBe(hash2);
    });
  });

  describe("JWT Tokens", () => {
    it("should generate a token", () => {
      const payload = { userId: 1, username: "admin" };
      const token = generateToken(payload);

      expect(token).toBeDefined();
      expect(typeof token).toBe("string");
      expect(token.split(".")).toHaveLength(3); // JWT has 3 parts
    });

    it("should verify a valid token", () => {
      const payload = { userId: 1, username: "admin" };
      const token = generateToken(payload);

      const decoded = verifyToken(token);
      expect(decoded).toBeDefined();
      expect(decoded.userId).toBe(1);
      expect(decoded.username).toBe("admin");
    });

    it("should reject an invalid token", () => {
      const decoded = verifyToken("invalid.token.here");
      expect(decoded).toBeNull();
    });

    it("should include standard JWT claims", () => {
      const payload = { userId: 1 };
      const token = generateToken(payload);
      const decoded = verifyToken(token);

      // Asserted by name, not read from the module: the issuer is verified as
      // well as signed, so changing it invalidates every token minted under
      // the old one. That is a decision, and it should have to be made twice.
      expect(decoded.iss).toBe("leviro-relay");
      expect(decoded.iat).toBeDefined();
      expect(decoded.exp).toBeDefined();
    });
  });
});
