/**
 * Templates Routes
 *
 * Manage message templates
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import * as templatesController from "../controllers/templatesController.js";
import { config } from "../lib/config.js";
import { handleUploadErrors, mimeTypeFilter } from "../lib/uploadErrors.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

// Ensure uploads/templates directory exists
const templatesUploadDir = path.join(config.uploadsDir, "templates");
if (!fs.existsSync(templatesUploadDir)) {
  fs.mkdirSync(templatesUploadDir, { recursive: true });
}

// File upload configuration for templates
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, templatesUploadDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = /^\.[a-z0-9]{1,15}$/.test(ext) ? ext : "";
    cb(null, `template-${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: config.upload.maxFileSize },
  // The configured allowlist, not a second hardcoded list: a template's media
  // is sent through the same pipeline as a composed message, so anything the
  // send path accepts has to be storable on a template too.
  fileFilter: mimeTypeFilter(),
});

// GET /templates - Templates management page
router.get("/", requireAuth, templatesController.showTemplates);

// POST /templates - Create template (with optional file upload)
router.post(
  "/",
  requireAuth,
  handleUploadErrors(upload.single("media")),
  templatesController.createTemplate,
);

// DELETE /templates/:id - Delete template
router.delete("/:id", requireAuth, templatesController.deleteTemplate);

export default router;
