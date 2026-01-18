/**
 * Templates Routes
 *
 * Manage message templates
 */

import { Router } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { requireAuth } from "../middleware/auth.js";
import * as templatesController from "../controllers/templatesController.js";
import { config } from "../lib/config.js";

const router = Router();

// Ensure uploads/templates directory exists
const templatesUploadDir = path.join(config.uploadsDir, "templates");
if (!fs.existsSync(templatesUploadDir)) {
  fs.mkdirSync(templatesUploadDir, { recursive: true });
}

// File upload configuration for templates
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, templatesUploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, "template-" + uniqueSuffix + path.extname(file.originalname));
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: config.upload.maxFileSize },
  fileFilter: (req, file, cb) => {
    // Allow images, videos, audio, and documents
    const allowedMimes = [
      "image/jpeg",
      "image/png",
      "image/gif",
      "image/webp",
      "video/mp4",
      "video/webm",
      "video/quicktime",
      "audio/mpeg",
      "audio/ogg",
      "audio/wav",
      "audio/mp3",
      "audio/m4a",
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "text/plain",
    ];
    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Invalid file type"));
    }
  },
});

// GET /templates - Templates management page
router.get("/", requireAuth, templatesController.showTemplates);

// POST /templates - Create template (with optional file upload)
router.post(
  "/",
  requireAuth,
  upload.single("media"),
  templatesController.createTemplate,
);

// DELETE /templates/:id - Delete template
router.delete("/:id", requireAuth, templatesController.deleteTemplate);

export default router;
