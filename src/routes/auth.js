import { Router } from "express";
import { requireAuth, loginRateLimiter } from "../middleware/auth.js";
import { validateBody, schemas } from "../middleware/validation.js";
import * as authController from "../controllers/authController.js";

const router = Router();

// GET /auth/login - Login page
router.get("/login", authController.showLoginPage);

// POST /auth/login - Process login
router.post(
  "/login",
  loginRateLimiter,
  validateBody(schemas.login),
  authController.processLogin
);

// GET /auth/logout - Logout (redirect)
router.get("/logout", authController.logoutAndRedirect);

// GET /auth/me - Get current user info
router.get("/me", requireAuth, authController.getCurrentUser);

// POST /auth/change-password - Change password
router.post(
  "/change-password",
  requireAuth,
  validateBody(schemas.changePassword),
  authController.handleChangePassword
);

// POST /auth/change-username - Change username
router.post(
  "/change-username",
  requireAuth,
  authController.handleChangeUsername
);

export default router;
