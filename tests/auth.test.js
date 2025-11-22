/**
 * Authentication Tests
 */

import { jest } from '@jest/globals';
import {
  hashPassword,
  verifyPassword,
  generateToken,
  verifyToken,
  generateApiKey,
  hashApiKey,
} from '../src/services/auth.js';

describe('Authentication Service', () => {
  describe('Password Hashing', () => {
    it('should hash a password', async () => {
      const password = 'testpassword123';
      const hash = await hashPassword(password);

      expect(hash).toBeDefined();
      expect(hash).not.toBe(password);
      expect(hash.startsWith('$argon2')).toBe(true);
    });

    it('should verify correct password', async () => {
      const password = 'testpassword123';
      const hash = await hashPassword(password);

      const isValid = await verifyPassword(password, hash);
      expect(isValid).toBe(true);
    });

    it('should reject incorrect password', async () => {
      const password = 'testpassword123';
      const wrongPassword = 'wrongpassword';
      const hash = await hashPassword(password);

      const isValid = await verifyPassword(wrongPassword, hash);
      expect(isValid).toBe(false);
    });

    it('should generate different hashes for same password', async () => {
      const password = 'testpassword123';
      const hash1 = await hashPassword(password);
      const hash2 = await hashPassword(password);

      expect(hash1).not.toBe(hash2);
    });
  });

  describe('JWT Tokens', () => {
    it('should generate a token', () => {
      const payload = { userId: 1, username: 'admin' };
      const token = generateToken(payload);

      expect(token).toBeDefined();
      expect(typeof token).toBe('string');
      expect(token.split('.')).toHaveLength(3); // JWT has 3 parts
    });

    it('should verify a valid token', () => {
      const payload = { userId: 1, username: 'admin' };
      const token = generateToken(payload);

      const decoded = verifyToken(token);
      expect(decoded).toBeDefined();
      expect(decoded.userId).toBe(1);
      expect(decoded.username).toBe('admin');
    });

    it('should reject an invalid token', () => {
      const decoded = verifyToken('invalid.token.here');
      expect(decoded).toBeNull();
    });

    it('should include standard JWT claims', () => {
      const payload = { userId: 1 };
      const token = generateToken(payload);
      const decoded = verifyToken(token);

      expect(decoded.iss).toBe('wa-scheduler');
      expect(decoded.iat).toBeDefined();
      expect(decoded.exp).toBeDefined();
    });
  });

  describe('API Keys', () => {
    it('should generate API key with correct prefix', () => {
      const apiKey = generateApiKey();

      expect(apiKey).toBeDefined();
      expect(apiKey.startsWith('wask_')).toBe(true);
    });

    it('should generate unique API keys', () => {
      const key1 = generateApiKey();
      const key2 = generateApiKey();

      expect(key1).not.toBe(key2);
    });

    it('should hash API key consistently', async () => {
      const apiKey = 'wask_test123';
      const hash1 = await hashApiKey(apiKey);
      const hash2 = await hashApiKey(apiKey);

      expect(hash1).toBe(hash2);
    });

    it('should generate different hashes for different keys', async () => {
      const key1 = 'wask_key1';
      const key2 = 'wask_key2';

      const hash1 = await hashApiKey(key1);
      const hash2 = await hashApiKey(key2);

      expect(hash1).not.toBe(hash2);
    });
  });
});
