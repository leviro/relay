/**
 * Templates API Routes (MongoDB-backed)
 */

import { Router } from "express";
import * as ctrl from "../controllers/templatesMgController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

// GET /api/templates — list
router.get("/", requireAuth, async (_req, res) => {
  const { getTemplates } = await import("../services/templatesService.js");
  const templates = await getTemplates();
  res.json({ success: true, data: { templates } });
});

// POST /api/templates — create
router.post(
  "/",
  requireAuth,
  ctrl.uploadTemplateFiles.single("media"),
  ctrl.handleCreateTemplate,
);

// PUT /api/templates/:id — update
router.put("/:id", requireAuth, ctrl.handleUpdateTemplate);

// DELETE /api/templates/:id — delete
router.delete("/:id", requireAuth, ctrl.handleDeleteTemplate);

// GET /api/templates/:id/variables — get variable definitions
router.get("/:id/variables", requireAuth, ctrl.getTemplateVariables);

// POST /api/templates/:id/preview — preview with variable values
router.post("/:id/preview", requireAuth, ctrl.handlePreviewTemplate);

// POST /api/templates/:id/bulk-send — upload Excel + queue campaign
router.post(
  "/:id/bulk-send",
  requireAuth,
  ctrl.uploadTemplateFiles.single("excel"),
  ctrl.handleBulkSend,
);

export default router;
