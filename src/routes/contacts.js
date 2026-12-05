/**
 * Contacts Routes
 *
 * Routes for contact management
 */

import crypto from "node:crypto";
import path from "node:path";
import express from "express";
import multer from "multer";
import * as contactsController from "../controllers/contactsController.js";
import { config } from "../lib/config.js";
import { extensionFilter, handleUploadErrors } from "../lib/uploadErrors.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();

// File upload configuration
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    // Ensure uploads directory exists (should be created by app init, but safety first)
    cb(null, config.uploadsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = /^\.[a-z0-9]{1,15}$/.test(ext) ? ext : "";
    cb(null, `contacts-import-${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: config.upload.maxFileSize }, // 50MB from config
  // By extension: Windows with Excel installed reports a `.csv` as
  // `application/vnd.ms-excel`, so a mime-type filter would reject the exact
  // file this endpoint exists to take.
  fileFilter: extensionFilter([".csv", ".xlsx"]),
});

router.use(requireAuth);

// View
router.get("/", contactsController.renderContactsPage);

// Contacts CRUD
router.post("/", contactsController.create);
router.put("/:id", contactsController.update);
router.delete("/:id", contactsController.remove);

// Batch Operations
router.post(
  "/upload",
  // See `handleUploadErrors`: the spreadsheet imports filter by extension and
  // are validated by the parser, not by a signature a CSV does not have.
  handleUploadErrors(upload.single("file"), { verifyContent: false }),
  contactsController.upload,
);
router.get("/validation-status", contactsController.validationStatus);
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
