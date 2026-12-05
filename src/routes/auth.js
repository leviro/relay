import { Router } from "express";
import * as authController from "../controllers/authController.js";
import {
  loginAccountRateLimiter,
  loginIpRateLimiter,
  loginRateLimiter,
  requireAuth,
} from "../middleware/auth.js";
import { schemas, validateBody } from "../middleware/validation.js";

const router = Router();

// GET /auth/login - Login page
router.get("/login", authController.showLoginPage);

// POST /auth/login - Process login
// Order is load-bearing: per-IP and per-(IP, username) limiters run *before*
// the distributed per-account limiter so a single attacker IP cannot burn the
// global per-account budget and lock out legitimate operators on other IPs.
router.post(
  "/login",
  loginIpRateLimiter,
  loginRateLimiter,
  loginAccountRateLimiter,
  validateBody(schemas.login),
  authController.processLogin,
);

// POST /auth/logout - Clear the session cookie for the SPA
router.post("/logout", authController.logoutAndRedirect);

// POST /auth/logout-all - Revoke every token issued to this account, including
// the one making the request. The password is not required: an operator who
// suspects a stolen session should be able to end it without first proving
// something to a session that may not be theirs.
router.post("/logout-all", requireAuth, authController.logoutEverywhere);

// GET /auth/me - Get current user info
router.get("/me", requireAuth, authController.getCurrentUser);

// Confirming the admin password once per browser session, so minting an API
// key or a webhook secret does not ask for it every single time.
router.get(
  "/password-confirmed",
  requireAuth,
  authController.getPasswordConfirmation,
);
router.post("/confirm-password", requireAuth, authController.confirmPassword);

// POST /auth/change-password - Change password
router.post(
  "/change-password",
  requireAuth,
  validateBody(schemas.changePassword),
  authController.handleChangePassword,
);

// POST /auth/change-username - Change username
router.post(
  "/change-username",
  requireAuth,
  authController.handleChangeUsername,
);

export default router;
