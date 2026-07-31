/**
 * API Routes
 *
 * /api/v1 endpoints
 */

import path from "node:path";
import express from "express";
import multer from "multer";
import apiController from "../controllers/apiController.js";
import { requireApiKey } from "../middleware/apiAuth.js";
import { apiResponse } from "../middleware/apiResponse.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();
export const tokenRoutes = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, "uploads/");
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(
      null,
      `${file.fieldname}-${uniqueSuffix}${path.extname(file.originalname)}`,
    );
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit
});

// Apply standard response helper to all API routes
router.use(apiResponse);
tokenRoutes.use(apiResponse);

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
tokenRoutes.get("/tokens", requireAuth, apiController.listApiTokens);
tokenRoutes.get("/tokens/:id", requireAuth, apiController.getApiToken);
tokenRoutes.post("/tokens", requireAuth, apiController.createApiToken);
tokenRoutes.patch("/tokens/:id", requireAuth, apiController.updateApiToken);
tokenRoutes.post(
  "/tokens/:id/regenerate",
  requireAuth,
  apiController.regenerateApiToken,
);
tokenRoutes.delete("/tokens/:id", requireAuth, apiController.deleteApiToken);

export default router;
