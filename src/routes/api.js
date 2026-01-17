/**
 * API Routes
 *
 * /api/v1 endpoints
 */

import express from "express";
import multer from "multer";
import path from "path";
import apiController from "../controllers/apiController.js";
import { requireApiKey } from "../middleware/apiAuth.js";
import { requireAuth } from "../middleware/auth.js";
import { apiResponse } from "../middleware/apiResponse.js";

const router = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, "uploads/");
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(
      null,
      file.fieldname + "-" + uniqueSuffix + path.extname(file.originalname),
    );
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit
});

// Apply standard response helper to all API routes
router.use(apiResponse);

// ==========================================
// Public API Routes (X-API-Key Protected)
// ==========================================

// Messages
router.post(
  "/messages/send",
  requireApiKey,
  upload.single("media"),
  apiController.sendMessage,
);

router.post(
  "/messages/schedule",
  requireApiKey,
  apiController.sendMessage, // Same controller handles scheduleAt
);

router.get("/messages/:jobId", requireApiKey, apiController.getMessage);
router.delete("/messages/:jobId", requireApiKey, apiController.deleteMessage);

// Templates
router.get("/templates", requireApiKey, apiController.listTemplates);
router.post("/templates/:id/send", requireApiKey, apiController.sendTemplate);

// ==========================================
// Internal API Routes (JWT Protected)
// ==========================================

// Token Management
router.get("/tokens", requireAuth, apiController.listApiTokens);
router.get("/tokens/:id", requireAuth, apiController.getApiToken);
router.post("/tokens", requireAuth, apiController.createApiToken);
router.patch("/tokens/:id", requireAuth, apiController.updateApiToken);
router.post(
  "/tokens/:id/regenerate",
  requireAuth,
  apiController.regenerateApiToken,
);
router.delete("/tokens/:id", requireAuth, apiController.deleteApiToken);

export default router;
