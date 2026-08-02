/**
 * Telegram routes.
 */

import { Router } from "express";
import * as ctrl from "../controllers/telegramController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth);

// Bot connection
router.get("/", ctrl.showTelegram);
router.post("/connect", ctrl.connectBot);
router.post("/disconnect", ctrl.disconnectBot);
router.post("/sync", ctrl.syncChats);

// Chat directory
router.get("/chats", ctrl.getChats);
router.post("/chats", ctrl.addChat);
router.delete("/chats/:chatId", ctrl.deleteChat);

// Mirroring rules
router.get("/links", ctrl.getLinks);
router.post("/links", ctrl.saveLink);
router.patch("/links/:id", ctrl.patchLink);
router.delete("/links/:id", ctrl.removeLink);

// Composing
router.post("/preview", ctrl.previewMessage);
router.post(
  "/send",
  ctrl.uploadTelegramMedia.single("media"),
  ctrl.sendMessage,
);

// Sent/scheduled messages
router.get("/messages", ctrl.getMessages);
router.post("/messages/:jobId/cancel", ctrl.cancelMessage);
router.post("/messages/:jobId/reschedule", ctrl.rescheduleMessage);

export default router;
