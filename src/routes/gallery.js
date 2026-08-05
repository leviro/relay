/**
 * Gallery + space-manager routes.
 */

import { Router } from "express";
import * as ctrl from "../controllers/galleryController.js";
import { handleUploadErrors } from "../lib/uploadErrors.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth);

// Storage routes are declared before `/:id` so "storage" is not read as an id.
router.get("/storage", ctrl.showStorage);
router.post("/storage/cleanup", ctrl.runStorageCleanup);
router.get("/storage/limit", ctrl.getGalleryLimit);
router.put("/storage/limit", ctrl.setGalleryLimit);

router.get("/", ctrl.listGallery);
router.post(
  "/",
  handleUploadErrors(ctrl.uploadGalleryMedia.array("media", 20)),
  ctrl.uploadToGallery,
);

router.get("/:id", ctrl.getGallery);
router.patch("/:id", ctrl.patchGallery);
router.delete("/:id", ctrl.removeGallery);

export default router;
