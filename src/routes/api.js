/**
 * API Routes
 *
 * /api/v1 endpoints
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import multer from "multer";
import apiController from "../controllers/apiController.js";
import apiExtras from "../controllers/apiExtrasController.js";
import { config } from "../lib/config.js";
import { handleUploadErrors, mimeTypeFilter } from "../lib/uploadErrors.js";
import { requireApiKey } from "../middleware/apiAuth.js";
import { apiResponse } from "../middleware/apiResponse.js";
import { requireAuth } from "../middleware/auth.js";
import { requirePassword } from "../middleware/requirePassword.js";

const router = express.Router();
export const tokenRoutes = express.Router();

/**
 * Where the public API's uploads land.
 *
 * `config.uploadsDir`, not the relative `"uploads/"` this used to pass. A
 * relative destination is resolved against the *process's working directory*,
 * so with `DATA_ROOT` set — which is the whole point of `DATA_ROOT` — this
 * wrote to a directory the worker never reads. Nothing errored: the job queued,
 * the worker ran, and the file was not there. Every other multer in this app
 * already uses the configured path; this was the one that did not.
 */
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(config.uploadsDir)) {
      fs.mkdirSync(config.uploadsDir, { recursive: true, mode: 0o700 });
    }
    cb(null, config.uploadsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = /^\.[a-z0-9]{1,15}$/.test(ext) ? ext : "";
    const safeField =
      String(file.fieldname || "file")
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .slice(0, 32) || "file";
    cb(null, `${safeField}-${crypto.randomUUID()}${safeExt}`);
  },
});

const API_MAX_UPLOAD_BYTES = config.upload.maxFileSize;

const upload = multer({
  storage: storage,
  limits: { fileSize: API_MAX_UPLOAD_BYTES },
  // The public surface had no filter at all, so it accepted any declared type
  // the caller cared to name. The bytes are checked separately, after the file
  // is written — see `handleUploadErrors`.
  fileFilter: mimeTypeFilter(),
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
  handleUploadErrors(upload.single("media"), {
    maxBytes: API_MAX_UPLOAD_BYTES,
  }),
  apiController.sendMessage,
);

// The same controller handles `scheduleAt`, and docs/API.md documents this as
// taking "the same body as /messages/send" — which includes `media`. Without
// the upload middleware a multipart request left `req.body` undefined and
// answered 500 rather than scheduling anything.
router.post(
  "/messages/schedule",
  requireApiKey,
  handleUploadErrors(upload.single("media"), {
    maxBytes: API_MAX_UPLOAD_BYTES,
  }),
  apiController.sendMessage,
);

// Interactive formats. Declared before `/messages/:jobId` so "poll" and
// "interactive" are never read as a job id.
router.post("/messages/poll", requireApiKey, apiExtras.sendPoll);
router.post("/messages/interactive", requireApiKey, apiExtras.sendInteractive);

router.get("/messages/:jobId", requireApiKey, apiController.getMessage);
router.delete("/messages/:jobId", requireApiKey, apiController.deleteMessage);

// Rewrite a message (queued or delivered) and recall a delivered one. The
// recall is `/:jobId/message`, distinct from `DELETE /:jobId`, which cancels a
// *queued* job — deleting the record and unsending what the recipient already
// read are different enough to deserve different URLs.
router.patch("/messages/:jobId", requireApiKey, apiExtras.editMessage);
router.delete(
  "/messages/:jobId/message",
  requireApiKey,
  apiExtras.revokeMessage,
);

// Status updates ("stories")
router.post(
  "/status",
  requireApiKey,
  handleUploadErrors(upload.single("media"), {
    maxBytes: API_MAX_UPLOAD_BYTES,
  }),
  apiExtras.sendStatus,
);

// Campaigns
router.post("/campaigns", requireApiKey, apiExtras.createApiCampaign);
router.get("/campaigns/:id", requireApiKey, apiExtras.getApiCampaign);
router.post("/campaigns/:id/queue", requireApiKey, apiExtras.queueApiCampaign);

// Connection state, so a caller can decide between sending and scheduling
router.get("/session", requireApiKey, apiExtras.getSession);

// Templates
router.get("/templates", requireApiKey, apiController.listTemplates);
router.post("/templates/:id/send", requireApiKey, apiController.sendTemplate);

// ==========================================
// Internal API Routes (JWT Protected)
// ==========================================

// Token Management
tokenRoutes.get("/tokens", requireAuth, apiController.listApiTokens);
tokenRoutes.get("/tokens/:id", requireAuth, apiController.getApiToken);
tokenRoutes.post(
  "/tokens",
  requireAuth,
  requirePassword,
  apiController.createApiToken,
);
tokenRoutes.patch("/tokens/:id", requireAuth, apiController.updateApiToken);
tokenRoutes.post(
  "/tokens/:id/regenerate",
  requireAuth,
  requirePassword,
  apiController.regenerateApiToken,
);
tokenRoutes.delete("/tokens/:id", requireAuth, apiController.deleteApiToken);

export default router;
