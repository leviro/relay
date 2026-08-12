/**
 * Templates API Routes (MongoDB-backed)
 */

import { Router } from "express";
import * as ctrl from "../controllers/templatesMgController.js";
import { handleUploadErrors } from "../lib/uploadErrors.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth);

// GET /api/templates — list
router.get("/", ctrl.showTemplates);

// POST /api/templates — create
router.post(
  "/",
  handleUploadErrors(ctrl.uploadTemplateFiles.single("media")),
  ctrl.handleCreateTemplate,
);

// Version history. Declared before `/:id` so "versions" is never swallowed as
// an id by the parameterised routes below.
// Ahead of `/:id`, or "categories" is read as a template id.
router.get("/categories", ctrl.handleListCategories);
router.post("/categories", ctrl.handleCreateCategory);
router.put("/categories/:id", ctrl.handleUpdateCategory);
router.delete("/categories/:id", ctrl.handleDeleteCategory);

router.get("/:id/versions", ctrl.handleGetTemplateVersions);
router.get("/:id/versions/:version", ctrl.handleGetTemplateVersion);
router.post(
  "/:id/versions/:version/restore",
  ctrl.handleRestoreTemplateVersion,
);

// GET /api/templates/:id/variables — get variable definitions
router.get("/:id/variables", ctrl.getTemplateVariables);

// POST /api/templates/:id/preview — preview with variable values
router.post("/:id/preview", ctrl.handlePreviewTemplate);

// POST /api/templates/:id/bulk-send — upload Excel + queue campaign
router.post(
  "/:id/bulk-send",
  // Extension-filtered, and exempt from the byte check: a CSV has no
  // signature and the spreadsheet parser is the real validation here.
  handleUploadErrors(ctrl.uploadTemplateSpreadsheet.single("excel"), {
    verifyContent: false,
  }),
  ctrl.handleBulkSend,
);

// GET /api/templates/:id — single template
router.get("/:id", ctrl.handleGetTemplate);

// PUT /api/templates/:id — update (creates a new version)
router.put("/:id", ctrl.handleUpdateTemplate);

// DELETE /api/templates/:id — archive (?hard=true deletes outright)
router.delete("/:id", ctrl.handleDeleteTemplate);

export default router;
