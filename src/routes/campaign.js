/**
 * Campaign Routes
 */

import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import * as campaignController from "../controllers/campaignController.js";

const router = Router();

// GET /campaign — list
router.get("/", requireAuth, campaignController.showCampaigns);

// GET /campaign/new — new campaign form
router.get("/new", requireAuth, campaignController.showNewCampaign);

// POST /campaign — create
router.post(
  "/",
  requireAuth,
  campaignController.uploadCampaign.array("media", 10),
  campaignController.handleCreateCampaign,
);

// GET /campaign/:id — detail
router.get("/:id", requireAuth, campaignController.showCampaign);

// POST /campaign/:id/queue — queue for sending
router.post("/:id/queue", requireAuth, campaignController.handleQueueCampaign);

// DELETE /campaign/:id — delete
router.delete("/:id", requireAuth, campaignController.handleDeleteCampaign);

export default router;
