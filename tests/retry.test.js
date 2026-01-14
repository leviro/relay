/**
 * Retry System Tests
 */

import { jest } from '@jest/globals';
import {
  calculateDelay,
  isLoggedOutError,
  resetRetryState,
  getRetryState,
} from '../src/services/retry.js';

describe('Retry System', () => {
  beforeEach(() => {
    resetRetryState();
  });

  describe('calculateDelay', () => {
    it('should return 0 for first attempt', () => {
      expect(calculateDelay(0)).toBe(0);
    });

    it('should return 5000ms for second attempt', () => {
      expect(calculateDelay(1)).toBe(5000);
    });

    it('should return 10000ms for third attempt', () => {
      expect(calculateDelay(2)).toBe(10000);
    });

    it('should return 15000ms for fourth attempt', () => {
      expect(calculateDelay(3)).toBe(15000);
    });

    it('should return 20000ms for fifth attempt', () => {
      expect(calculateDelay(4)).toBe(20000);
    });
  });

  describe('isLoggedOutError', () => {
    it('should detect logged out error from status code 401', () => {
      const error = { output: { statusCode: 401 } };
      expect(isLoggedOutError(error)).toBe(true);
    });

    it('should detect logged out error from message', () => {
      const error = { message: 'Session logged out' };
      expect(isLoggedOutError(error)).toBe(true);
    });

    it('should detect device removed error', () => {
      const error = { message: 'Device has been removed from linked devices' };
      expect(isLoggedOutError(error)).toBe(true);
    });

    it('should not flag regular errors as logged out', () => {
      const error = { message: 'Network timeout' };
      expect(isLoggedOutError(error)).toBe(false);
    });

    it('should handle null error gracefully', () => {
      expect(isLoggedOutError(null)).toBe(false);
    });

    it('should handle undefined error gracefully', () => {
      expect(isLoggedOutError(undefined)).toBe(false);
    });
  });

  describe('getRetryState', () => {
    it('should return initial state', () => {
      const state = getRetryState();
      expect(state.attempts).toBe(0);
      expect(state.isRetrying).toBe(false);
      expect(state.lastError).toBeNull();
    });
  });

  describe('resetRetryState', () => {
    it('should reset state to initial values', () => {
      // Modify state somehow then reset
      resetRetryState();
      const state = getRetryState();
      expect(state.attempts).toBe(0);
      expect(state.isRetrying).toBe(false);
    });
  });
});
