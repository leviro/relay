/**
 * Authentication Routes
 *
 * Login, logout, and session management
 */

import { Router } from 'express';
import { authenticateAdmin, changePassword, ensureAdminExists } from '../services/auth.js';
import { requireAuth, bruteForceProtection, rateLimit } from '../middleware/auth.js';
import { validateBody, schemas } from '../middleware/validation.js';
import { createLogger } from '../lib/logger.js';

const router = Router();
const logger = createLogger('auth-routes');

// Ensure admin exists on startup
ensureAdminExists().catch(err => logger.error('Failed to ensure admin exists:', err));

/**
 * GET /auth/login - Login page
 */
router.get('/login', (req, res) => {
  // If already logged in, redirect to dashboard
  if (req.cookies?.auth_token) {
    return res.redirect('/');
  }
  res.render('auth/login', {
    title: 'Login - WhatsApp Scheduler',
    error: null,
  });
});

/**
 * POST /auth/login - Process login
 */
router.post('/login',
  rateLimit({ windowMs: 15 * 60 * 1000, maxRequests: 10, message: 'Too many login attempts' }),
  bruteForceProtection,
  validateBody(schemas.login),
  async (req, res) => {
    try {
      const { username, password } = req.body;

      const result = await authenticateAdmin(username, password);

      if (!result) {
        return res.status(401).json({
          success: false,
          error: 'Invalid username or password',
        });
      }

      // Set HTTP-only cookie
      res.cookie('auth_token', result.token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 24 * 60 * 60 * 1000, // 24 hours
      });

      logger.info(`User ${username} logged in from ${req.ip}`);

      res.json({
        success: true,
        message: 'Login successful',
        user: result.user,
      });

    } catch (error) {
      logger.error('Login error:', error);
      res.status(500).json({
        success: false,
        error: 'An error occurred during login',
      });
    }
  }
);

/**
 * POST /auth/logout - Logout
 */
router.post('/logout', (req, res) => {
  res.clearCookie('auth_token');
  res.json({
    success: true,
    message: 'Logged out successfully',
  });
});

/**
 * GET /auth/logout - Logout (GET for convenience)
 */
router.get('/logout', (req, res) => {
  res.clearCookie('auth_token');
  res.redirect('/auth/login');
});

/**
 * GET /auth/me - Get current user info
 */
router.get('/me', requireAuth, (req, res) => {
  res.json({
    success: true,
    user: req.user,
  });
});

/**
 * POST /auth/change-password - Change password
 */
router.post('/change-password',
  requireAuth,
  validateBody(schemas.changePassword),
  async (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body;

      await changePassword(req.user.userId, currentPassword, newPassword);

      // Clear the cookie to force re-login
      res.clearCookie('auth_token');

      res.json({
        success: true,
        message: 'Password changed successfully. Please log in again.',
      });

    } catch (error) {
      logger.error('Change password error:', error);
      res.status(400).json({
        success: false,
        error: error.message,
      });
    }
  }
);

export default router;
