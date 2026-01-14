/**
 * Session Routes
 *
 * WhatsApp session management endpoints
 */

import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import * as sessionController from "../controllers/sessionController.js";

const router = Router();

// All session routes require authentication
router.use(requireAuth);

// GET /session/status - Get current session status
router.get("/status", sessionController.getStatus);

// POST /session/connect - Start/reconnect session
router.post("/connect", sessionController.connect);

// POST /session/logout - Logout and delete session
router.post("/logout", sessionController.logout);

// POST /session/refresh - Refresh contacts and groups
router.post("/refresh", sessionController.refresh);

// GET /session/contacts - Get all contacts
router.get("/contacts", sessionController.getSessionContacts);

// GET /session/groups - Get all groups
router.get("/groups", sessionController.getSessionGroups);

// GET /session/channels - Get all channels
router.get("/channels", sessionController.getSessionChannels);

export default router;
