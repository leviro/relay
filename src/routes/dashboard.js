/**
 * Dashboard Routes
 *
 * Admin dashboard web interface
 */

import { Router } from "express";
import { getAuditLogs, showAuditLog } from "../controllers/auditController.js";
import * as dashboardController from "../controllers/dashboardController.js";
import { handleUploadErrors } from "../lib/uploadErrors.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

// GET / - Dashboard home
router.get("/", requireAuth, dashboardController.showDashboard);

// GET /session - Session management page
router.get("/session", requireAuth, dashboardController.showSession);

// GET /compose - Compose message page
router.get("/compose", requireAuth, dashboardController.showCompose);

// GET /compose/recipients - one page of one directory, searched server-side.
// Declared before /compose/:anything below so the literal wins.
router.get(
  "/compose/recipients",
  requireAuth,
  dashboardController.searchComposeRecipients,
);

// GET /compose/validate - Validate a phone number or JID
router.get(
  "/compose/validate",
  requireAuth,
  dashboardController.validateRecipient,
);

// GET /compose/recipient-profile - real photo + metadata for the preview header
router.get(
  "/compose/recipient-profile",
  requireAuth,
  dashboardController.getRecipientPreviewProfile,
);

// POST /compose - Send/schedule message
router.post(
  "/compose",
  requireAuth,
  handleUploadErrors(dashboardController.upload.array("media", 10)),
  dashboardController.handleCompose,
);

// GET /queue - Message queue page
router.get("/queue", requireAuth, dashboardController.showQueue);

// GET /queue/:jobId - One job, for a surface holding only its id (the calendar)
router.get("/queue/:jobId", requireAuth, dashboardController.handleGetJob);

// POST /queue/:jobId/cancel - Cancel a job
router.post(
  "/queue/:jobId/cancel",
  requireAuth,
  dashboardController.handleCancelJob,
);

// DELETE /queue/:jobId - Delete a job
router.delete(
  "/queue/:jobId",
  requireAuth,
  dashboardController.handleDeleteJob,
);

// POST /queue/:jobId/reschedule - Reschedule a job
router.post(
  "/queue/:jobId/reschedule",
  requireAuth,
  dashboardController.handleRescheduleJob,
);

// PATCH /queue/:jobId - Rewrite a queued or already-delivered message.
// Multipart like /compose, because a queued message can be retyped and the
// new type may carry files. A JSON body still works — multer passes a request
// with no multipart part straight through.
router.patch(
  "/queue/:jobId",
  requireAuth,
  handleUploadErrors(dashboardController.upload.array("media", 10)),
  dashboardController.handleEditJob,
);

// DELETE /queue/:jobId/message - Recall a delivered message for everyone
router.delete(
  "/queue/:jobId/message",
  requireAuth,
  dashboardController.handleRevokeJob,
);

// DELETE /queue/:jobId/status - Delete a status message from WhatsApp
router.delete(
  "/queue/:jobId/status",
  requireAuth,
  dashboardController.handleDeleteStatus,
);

// GET /scheduled - Scheduled messages page
router.get("/scheduled", requireAuth, dashboardController.showScheduled);

// GET /logs - System logs page
router.get("/logs", requireAuth, dashboardController.showLogs);

// GET /logs/:filename/download - Download a log file
router.get(
  "/logs/:filename/download",
  requireAuth,
  dashboardController.downloadLogFile,
);

// DELETE /logs/:filename - Delete a log file
router.delete(
  "/logs/:filename",
  requireAuth,
  dashboardController.deleteLogFile,
);

// GET /api-access - API Access management page
router.get("/api-access", requireAuth, dashboardController.showApiAccess);

// GET /upload-limits - the size/type limits the server enforces
router.get("/upload-limits", requireAuth, dashboardController.getUploadLimits);

// GET /settings - Settings page
router.get("/settings", requireAuth, dashboardController.showSettings);

// PUT /settings/proxy - Set or remove the WhatsApp connection's proxy
router.put(
  "/settings/proxy",
  requireAuth,
  dashboardController.updateConnectionProxy,
);

// POST /settings/proxy/test - Report the public IP with and without the proxy
router.post(
  "/settings/proxy/test",
  requireAuth,
  dashboardController.testConnectionProxy,
);

// GET /audit — Audit log viewer
router.get("/audit", requireAuth, showAuditLog);
// GET /audit.json — JSON API for audit logs
router.get("/audit.json", requireAuth, getAuditLogs);

// GET /compose/label-chats?labelId=xxx
// Returns the WhatsApp chats associated with a label (for compose form preview)
router.get("/compose/label-chats", requireAuth, async (req, res) => {
  try {
    const { labelId } = req.query;
    if (typeof labelId !== "string" || !labelId)
      return res.json({ success: false, message: "labelId required" });
    const { Label } = await import("../models/Label.js");
    const label = await Label.findOne({ waId: labelId }).lean();
    if (!label)
      return res.json({ success: true, data: { label: null, chats: [] } });
    const { getRecipientNameMap } = await import(
      "../services/recipientDirectory.js"
    );
    const names = await getRecipientNameMap(label.associatedJids || []);
    const chats = (label.associatedJids || []).map((jid) => ({
      jid,
      name: names.get(jid) || jid,
    }));
    return res.json({ success: true, data: { label, chats } });
  } catch (err) {
    return res.json({ success: false, message: err.message });
  }
});

export default router;
