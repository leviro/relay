/**
 * Templates Routes
 *
 * Manage message templates
 */

import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import * as templatesController from "../controllers/templatesController.js";

const router = Router();

// GET /templates - Templates management page
router.get("/", requireAuth, templatesController.showTemplates);

// POST /templates - Create template
router.post("/", requireAuth, templatesController.createTemplate);

// DELETE /templates/:id - Delete template
router.delete("/:id", requireAuth, templatesController.deleteTemplate);

export default router;
