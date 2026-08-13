/**
 * Telegram routes.
 */

import { Router } from "express";
import * as ctrl from "../controllers/telegramController.js";
import { handleUploadErrors } from "../lib/uploadErrors.js";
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
// Bulk first, so "bulk" is never read as a link id by the routes below.
router.post("/links/bulk", ctrl.saveLinks);
router.post("/links", ctrl.saveLink);
router.patch("/links/:id", ctrl.patchLink);
router.delete("/links/:id", ctrl.removeLink);

// Composing
router.post("/preview", ctrl.previewMessage);
router.post(
  "/send",
  handleUploadErrors(ctrl.uploadTelegramMedia.single("media")),
  ctrl.sendMessage,
);

// Sent/scheduled messages
router.get("/messages", ctrl.getMessages);
router.post("/messages/:jobId/cancel", ctrl.cancelMessage);
router.post("/messages/:jobId/reschedule", ctrl.rescheduleMessage);
// Multipart like /send, because a queued message can be retyped and the new
// type may carry a file. A JSON body passes straight through multer.
router.patch(
  "/messages/:jobId",
  handleUploadErrors(ctrl.uploadTelegramMedia.single("media")),
  ctrl.editMessage,
);

// Personal account (MTProto) — a real Telegram user, not the bot above
router.get("/user-session/status", ctrl.getUserSessionStatus);
router.post("/user-session/login/start", ctrl.startUserLogin);
router.post("/user-session/login/code", ctrl.submitUserLoginCode);
router.post("/user-session/login/password", ctrl.submitUserLoginPassword);
router.post("/user-session/logout", ctrl.logoutUserSession);
router.post("/user-session/sync", ctrl.syncUserChats);
router.get("/user-session/chats", ctrl.getUserChats);
router.post(
  "/user-session/send",
  handleUploadErrors(ctrl.uploadTelegramMedia.single("media")),
  ctrl.sendUserMessage,
);

export default router;
