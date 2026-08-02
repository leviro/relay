/**
 * Contacts Routes
 *
 * Routes for contact management
 */

import path from "node:path";
import express from "express";
import multer from "multer";
import * as contactsController from "../controllers/contactsController.js";
import { config } from "../lib/config.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();

// File upload configuration
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    // Ensure uploads directory exists (should be created by app init, but safety first)
    cb(null, config.uploadsDir);
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(
      null,
      `contacts-import-${uniqueSuffix}${path.extname(file.originalname)}`,
    );
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: config.upload.maxFileSize }, // 50MB from config
  fileFilter: (_req, file, cb) => {
    // Basic CSV/Excel check
    const allowed = [".csv", ".xlsx"];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("Invalid file type. Only CSV and Excel files are allowed."));
    }
  },
});

router.use(requireAuth);

// View
router.get("/", contactsController.renderContactsPage);

// Contacts CRUD
router.post("/", contactsController.create);
router.put("/:id", contactsController.update);
router.delete("/:id", contactsController.remove);

// Batch Operations
router.post("/upload", upload.single("file"), contactsController.upload);
router.post("/validate", contactsController.validateSelected);
router.post("/validate-batch", contactsController.validateBatch);
router.post("/:id/validate", contactsController.validateSingle);

// Channels
router.get("/channels", contactsController.getChannels);

// Groups
router.post("/groups", contactsController.createGroup);
router.delete("/groups/:id", contactsController.deleteGroup);
router.get("/groups/:id/members", contactsController.getGroupMembers);
router.post("/groups/:id/members", contactsController.addMembers);
router.delete(
  "/groups/:id/members/:contactId",
  contactsController.removeMember,
);

export default router;
