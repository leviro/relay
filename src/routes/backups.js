/**
 * Backup API routes.
 *
 * All of them require an authenticated session. The Google OAuth callback is
 * the awkward one: it arrives as a top-level browser navigation from
 * accounts.google.com, so it cannot carry the `X-Requested-With` header the
 * `internalOnly` gate wants (see the note on /api/media in src/index.js) — but
 * it still runs behind `requireAuth`, and it only accepts a `state` that names
 * a destination this installation already created.
 */

import { Router } from "express";
import * as ctrl from "../controllers/backupsController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth);

// Declared before `/:id` so "runs" is never read as an id.
router.get("/runs", ctrl.handleListRuns);

router.get("/", ctrl.showBackups);
router.post("/", ctrl.handleCreateDestination);

// Checks credentials that have not been saved yet, so it deliberately carries
// no id — the destination it describes may not exist. `/:id/test` below is the
// saved-destination equivalent.
router.post("/test", ctrl.handleTestCredentials);

router.post("/:id/test", ctrl.handleTestDestination);
router.post("/:id/run", ctrl.handleRunBackup);
router.post("/:id/oauth/google", ctrl.handleStartGoogleAuth);

router.put("/:id", ctrl.handleUpdateDestination);
router.delete("/:id", ctrl.handleDeleteDestination);

/**
 * The Google OAuth callback, mounted separately and ahead of the
 * `internalOnly` gate in src/index.js.
 *
 * Google sends the operator's browser here as a top-level navigation, so the
 * request cannot carry the `X-Requested-With` header that gate requires — the
 * same reason /api/media is mounted early. It is still behind `requireAuth`,
 * and the `state` it accepts has to name a destination this installation
 * already created.
 */
export const oauthRouter = Router();
oauthRouter.use(requireAuth);
oauthRouter.get("/google/callback", ctrl.handleGoogleCallback);

export default router;
