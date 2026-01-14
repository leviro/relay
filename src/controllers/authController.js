/**
 * Auth Controller
 *
 * Handles authentication-related HTTP requests
 */

import { authenticateAdmin, changePassword } from "../services/auth.js";
import {
  sendSuccess,
  sendError,
  sendUnauthorized,
} from "../lib/responseHelpers.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("auth-controller");

/**
 * GET /auth/login - Render login page
 */
export function showLoginPage(req, res) {
  // If already logged in, redirect to dashboard
  if (req.cookies?.auth_token) {
    return res.redirect("/");
  }
  res.render("auth/login", {
    title: "Login - WhatsApp Scheduler",
    error: null,
  });
}

/**
 * POST /auth/login - Process login
 */
export async function processLogin(req, res) {
  try {
    const { username, password } = req.body;

    const result = await authenticateAdmin(username, password);

    if (!result) {
      return sendUnauthorized(res, "Invalid username or password");
    }

    // Set HTTP-only cookie with security options
    res.cookie("auth_token", result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    });

    logger.info(`User ${username} logged in from ${req.ip}`);

    return sendSuccess(res, { user: result.user }, "Login successful");
  } catch (error) {
    logger.error("Login error:", error);
    return sendError(res, "An error occurred during login", 500);
  }
}

/**
 * GET /auth/logout - Logout (redirect)
 */
export function logoutAndRedirect(req, res) {
  res.clearCookie("auth_token");
  res.redirect("/auth/login");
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
    res.clearCookie("auth_token");

    return sendSuccess(
      res,
      null,
      "Password changed successfully. Please log in again."
    );
  } catch (error) {
    logger.error("Change password error:", error);
    return sendError(res, error.message, 400);
  }
}

export default {
  showLoginPage,
  processLogin,
  logoutAndRedirect,
  getCurrentUser,
  handleChangePassword,
};
