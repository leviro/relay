/**
 * Jest Test Setup
 */

// Set test environment variables
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-for-testing-purposes-32chars';
process.env.API_KEY = 'test-api-key-1234';
process.env.SESSION_SECRET = 'test-session-secret-for-testing-32chars';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_PASSWORD = 'testpassword';
process.env.DATABASE_PATH = ':memory:';
process.env.SESSION_PATH = './test-sessions';
process.env.TELEGRAM_ENABLED = 'false';

// Global test timeout
jest.setTimeout(30000);
