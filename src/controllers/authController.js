/**
 * Auth Controller
 *
 * Handles authentication-related HTTP requests
 */

import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS } from "../lib/authCookie.js";
import { createLogger } from "../lib/logger.js";
import {
  sendError,
  sendSuccess,
  sendUnauthorized,
} from "../lib/responseHelpers.js";
import {
  authenticateAdmin,
  changePassword,
  changeUsername,
} from "../services/auth.js";

const logger = createLogger("auth-controller");

/**
 * GET /auth/login - Render login page
 */
export function showLoginPage(req, res) {
  return res.json({
    success: true,
    data: { authenticated: Boolean(req.cookies?.[AUTH_COOKIE_NAME]) },
  });
}

/**
 * POST /auth/login - Process login
 */
export async function processLogin(req, res) {
  try {
    const { username, password } = req.body;

    const result = await authenticateAdmin(username, password, req.ip);

    if (!result) {
      return sendUnauthorized(res, "Invalid username or password");
    }

    // Set HTTP-only cookie with security options
    res.cookie(AUTH_COOKIE_NAME, result.token, {
      ...AUTH_COOKIE_OPTIONS,
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    });

    logger.info(`User ${username} logged in from ${req.ip}`);

    return sendSuccess(res, { user: result.user }, "Login successful");
  } catch (error) {
    logger.error({ err: error }, "Login error");
    return sendError(res, "An error occurred during login", 500);
  }
}

/**
 * POST /auth/logout - Clear the session cookie
 */
export function logoutAndRedirect(_req, res) {
  // The browser only removes a cookie when the clearing response repeats the
  // attributes it was set with. Clearing without them leaves the session
  // cookie in place on HTTPS, so "log out" logs nobody out.
  res.clearCookie(AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS);
  return sendSuccess(res, null, "Logged out successfully");
}

/**
 * GET /auth/me - Get current user info
 */
export function getCurrentUser(req, res) {
  return sendSuccess(res, { user: req.user });
}

/**
 * POST /auth/change-password - Change password
 */
export async function handleChangePassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body;

    await changePassword(req.user.userId, currentPassword, newPassword);

    // Clear the cookie to force re-login
    res.clearCookie(AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS);

    return sendSuccess(
      res,
      null,
      "Password changed successfully. Please log in again.",
    );
  } catch (error) {
    logger.error({ err: error }, "Change password error");
    return sendError(res, error.message, 400);
  }
}

/**
 * POST /auth/change-username - Change username
 */
export async function handleChangeUsername(req, res) {
  try {
    const { currentPassword, newUsername } = req.body;

    if (!newUsername || newUsername.length < 3) {
      return sendError(res, "Username must be at least 3 characters", 400);
    }

    await changeUsername(req.user.userId, currentPassword, newUsername);

    // Clear the cookie to force re-login
    res.clearCookie(AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS);

    return sendSuccess(
      res,
      null,
      "Username changed successfully. Please log in again.",
    );
  } catch (error) {
    logger.error({ err: error }, "Change username error");
    return sendError(res, error.message, 400);
  }
}

export default {
  showLoginPage,
  processLogin,
  logoutAndRedirect,
  getCurrentUser,
  handleChangePassword,
  handleChangeUsername,
};
