/**
 * Notification centre routes.
 */

import { Router } from "express";
import * as controller from "../controllers/notificationsController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth);

// GET /notifications - feed + unread count for the bell
router.get("/", controller.list);

// POST /notifications/read - mark some (or all) as read
router.post("/read", controller.read);

// DELETE /notifications - empty the feed
router.delete("/", controller.clear);

// GET /notifications/settings - per-type switches and the browser push config
router.get("/settings", controller.getPreferences);

// PUT /notifications/settings - switch types on and off
router.put("/settings", controller.updatePreferences);

// PUT /notifications/push - Firebase project details (server + browser halves)
router.put("/push", controller.updatePush);

// POST /notifications/push/token - this browser registering for push
router.post("/push/test", controller.testPush);

router.post("/push/token", controller.registerToken);

// DELETE /notifications/push/token - this browser opting out
router.delete("/push/token", controller.unregisterToken);

export default router;
