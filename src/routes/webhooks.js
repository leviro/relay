/**
 * Webhook subscription routes.
 *
 * These manage *outbound* webhooks — endpoints this app calls. There is no
 * inbound webhook receiver here, so nothing on this router is exempt from CSRF
 * or from the `internalOnly` gate: every one of them is a dashboard action by
 * a logged-in operator.
 */

import { Router } from "express";
import * as ctrl from "../controllers/webhooksController.js";
import { requireAuth } from "../middleware/auth.js";
import { requirePassword } from "../middleware/requirePassword.js";

const router = Router();

router.use(requireAuth);

router.get("/", ctrl.listWebhooks);
// Creating one hands back a signing secret, and rotating replaces it — both
// are credential-minting, so both ask for the password (once a session).
router.post("/", requirePassword, ctrl.createWebhook);

router.post("/:id/test", ctrl.testWebhook);
router.post("/:id/secret", requirePassword, ctrl.rotateWebhookSecret);

router.patch("/:id", ctrl.updateWebhook);
router.delete("/:id", ctrl.deleteWebhook);

export default router;
