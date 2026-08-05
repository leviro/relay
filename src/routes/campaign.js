/**
 * Campaign Routes
 */

import { Router } from "express";
import * as campaignController from "../controllers/campaignController.js";
import { handleUploadErrors } from "../lib/uploadErrors.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

// GET /campaign — list
router.get("/", requireAuth, campaignController.showCampaigns);

// GET /campaign/new — new campaign form
router.get("/new", requireAuth, campaignController.showNewCampaign);

// POST /campaign — create
router.post(
  "/",
  requireAuth,
  handleUploadErrors(campaignController.uploadCampaign.array("media", 10)),
  campaignController.handleCreateCampaign,
);

// GET /campaign/:id — detail
router.get("/:id", requireAuth, campaignController.showCampaign);

// POST /campaign/:id/queue — queue for sending
router.post("/:id/queue", requireAuth, campaignController.handleQueueCampaign);

// PATCH /campaign/:id/message — rewrite every delivered message
router.patch(
  "/:id/message",
  requireAuth,
  campaignController.handleEditCampaignMessage,
);

// DELETE /campaign/:id/message — recall every delivered message
router.delete(
  "/:id/message",
  requireAuth,
  campaignController.handleRevokeCampaignMessage,
);

// DELETE /campaign/:id — delete
router.delete("/:id", requireAuth, campaignController.handleDeleteCampaign);

export default router;
