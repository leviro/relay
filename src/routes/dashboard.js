/**
 * Dashboard Routes
 *
 * Admin dashboard web interface
 */

import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import * as dashboardController from "../controllers/dashboardController.js";

const router = Router();

// GET / - Dashboard home
router.get("/", requireAuth, dashboardController.showDashboard);

// GET /session - Session management page
router.get("/session", requireAuth, dashboardController.showSession);

// GET /compose - Compose message page
router.get("/compose", requireAuth, dashboardController.showCompose);

// GET /compose/validate - Validate a phone number or JID
router.get(
  "/compose/validate",
  requireAuth,
  dashboardController.validateRecipient,
);

// POST /compose - Send/schedule message
router.post(
  "/compose",
  requireAuth,
  dashboardController.upload.array("media", 10),
  dashboardController.handleCompose,
);

// GET /queue - Message queue page
router.get("/queue", requireAuth, dashboardController.showQueue);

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

// GET /settings - Settings page
router.get("/settings", requireAuth, dashboardController.showSettings);

export default router;
