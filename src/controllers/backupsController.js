/**
 * Backups Controller
 *
 * CRUD for backup destinations, plus the two things that are not CRUD: running
 * a backup on demand, and the Google OAuth round trip.
 *
 * The OAuth callback is the one route in this file the browser reaches by
 * redirect rather than by fetch, so it answers with a small HTML page instead
 * of JSON — Google sends the operator there, and they need to end up looking
 * at something, not at a JSON blob.
 */

import { BACKUP_CREDENTIAL_FIELDS } from "../dto/index.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { TEMPLATE_TOKENS } from "../lib/pathTemplate.js";
import {
  sendError,
  sendSuccess,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { BackupDestination } from "../models/BackupDestination.js";
import { enqueueBackupNow } from "../queues/backupQueue.js";
import {
  CREDENTIAL_PURPOSE,
  createDestination,
  deleteDestination,
  listDestinations,
  listRuns,
  testCredentials,
  testDestination,
  updateDestination,
} from "../services/backups.js";
import {
  authorizationUrl,
  exchangeCode,
  redirectUri,
} from "../services/storage/googleDrive.js";

const logger = createLogger("backups-controller");

/**
 * GET /api/backups — destinations, recent runs, and what a path template may
 * contain. The token list ships with the payload rather than being duplicated
 * in the client, so adding a token is a one-file change.
 */
export async function showBackups(_req, res) {
  try {
    const [destinations, { runs }] = await Promise.all([
      listDestinations(),
      listRuns({ limit: 50 }),
    ]);
    return sendSuccess(res, {
      destinations,
      runs,
      tokens: TEMPLATE_TOKENS,
      credentialFields: BACKUP_CREDENTIAL_FIELDS,
      // The redirect URI has to be registered on the operator's own OAuth
      // client, so it is shown to them rather than left to be guessed.
      googleRedirectUri: redirectUri(config.appBaseUrl),
    });
  } catch (err) {
    logger.error({ err }, "showBackups error");
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/backups
 */
export async function handleCreateDestination(req, res) {
  try {
    if (!String(req.body?.name || "").trim()) {
      return sendValidationError(res, ["A name is required"]);
    }
    const destination = await createDestination(
      req.body,
      req.user?.username || "admin",
    );
    return sendSuccess(res, { destination }, "Backup destination created");
  } catch (err) {
    logger.error({ err }, "handleCreateDestination error");
    return sendError(res, err.message, 400);
  }
}

/**
 * PUT /api/backups/:id
 */
export async function handleUpdateDestination(req, res) {
  try {
    const destination = await updateDestination(
      req.params.id,
      req.body,
      req.user?.username || "admin",
    );
    return sendSuccess(res, { destination }, "Backup destination updated");
  } catch (err) {
    logger.error({ err }, "handleUpdateDestination error");
    return sendError(res, err.message, 400);
  }
}

/**
 * DELETE /api/backups/:id
 */
export async function handleDeleteDestination(req, res) {
  try {
    await deleteDestination(req.params.id, req.user?.username || "admin");
    return sendSuccess(res, { deleted: true }, "Backup destination removed");
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * POST /api/backups/:id/test
 */
export async function handleTestDestination(req, res) {
  try {
    const result = await testDestination(req.params.id);
    return sendSuccess(res, result, result.detail);
  } catch (err) {
    // A failed credential check is the expected answer to "are these
    // credentials right", not a server fault — the message is the point.
    return sendError(res, err.message, 400);
  }
}

/**
 * POST /api/backups/test
 *
 * The same check as `/:id/test`, but for credentials still sitting in the
 * form. Deliberately not mounted under `/:id`: it applies to a destination
 * that may not exist yet, which is the whole reason it is useful.
 */
export async function handleTestCredentials(req, res) {
  try {
    const { provider, credentials, id } = req.body || {};
    const result = await testCredentials({ provider, credentials, id });
    return sendSuccess(res, result, result.detail);
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * POST /api/backups/:id/run
 *
 * Queued rather than run inline: an archive of a large gallery takes minutes
 * and would hold an HTTP request open for all of it, and the worker is where
 * the scheduled runs already happen.
 */
export async function handleRunBackup(req, res) {
  try {
    const destination = await BackupDestination.findById(req.params.id).lean();
    if (!destination)
      return sendError(res, "Backup destination not found", 404);
    await enqueueBackupNow(req.params.id);
    return sendSuccess(res, { queued: true }, "Backup started");
  } catch (err) {
    logger.error({ err }, "handleRunBackup error");
    return sendError(res, err.message, 500);
  }
}

/**
 * GET /api/backups/runs
 */
export async function handleListRuns(req, res) {
  try {
    const result = await listRuns({
      destinationId: req.query.destinationId,
      limit: Math.min(Number(req.query.limit) || 50, 200),
    });
    return sendSuccess(res, result);
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/backups/:id/oauth/google — begin the Drive consent flow.
 *
 * The client id and secret are saved first, so the callback (which arrives as
 * a plain browser redirect with no session state of its own beyond the cookie)
 * can find them by destination id.
 */
export async function handleStartGoogleAuth(req, res) {
  try {
    // Blank fields mean "use what is stored". The UI never receives a secret
    // back, so requiring both here would make re-authorising an existing
    // destination impossible without re-typing a value nobody has to hand.
    const { clientId, clientSecret } = req.body || {};
    if (clientId || clientSecret) {
      await updateDestination(
        req.params.id,
        { provider: "gdrive", credentials: { clientId, clientSecret } },
        req.user?.username || "admin",
      );
    }

    const stored = await readGoogleClient(req.params.id);
    if (!stored.clientId || !stored.clientSecret) {
      return sendValidationError(res, [
        "A Google OAuth client id and secret are required",
      ]);
    }

    return sendSuccess(res, {
      url: authorizationUrl({
        clientId: stored.clientId,
        baseUrl: config.appBaseUrl,
        state: req.params.id,
      }),
    });
  } catch (err) {
    logger.error({ err }, "handleStartGoogleAuth error");
    return sendError(res, err.message, 400);
  }
}

/**
 * The stored Google OAuth client for a destination, decrypted.
 *
 * @param {string} destinationId
 * @returns {Promise<{clientId?: string, clientSecret?: string}>}
 */
async function readGoogleClient(destinationId) {
  const doc = await BackupDestination.findById(destinationId)
    .select("+credentials")
    .lean();
  if (!doc) throw new Error("Backup destination not found");
  const stored =
    doc.credentials instanceof Map
      ? Object.fromEntries(doc.credentials)
      : (doc.credentials ?? {});
  const { decryptSecret } = await import("../lib/secretCrypto.js");
  const read = (field) =>
    stored[field] ? decryptSecret(stored[field], CREDENTIAL_PURPOSE) : null;
  return { clientId: read("clientId"), clientSecret: read("clientSecret") };
}

/**
 * @param {string} title
 * @param {string} message
 * @param {boolean} ok
 * @returns {string}
 */
function resultPage(title, message, ok) {
  const escapeHtml = (value) =>
    String(value).replace(
      /[&<>"]/g,
      (char) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char],
    );
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#0f172a;color:#e2e8f0}
main{max-width:32rem;padding:2rem;text-align:center}h1{color:${ok ? "#34d399" : "#f87171"}}
a{color:#34d399}</style></head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>
<p><a href="/backups">Back to backups</a></p></main></body></html>`;
}

/**
 * GET /api/backups/oauth/google/callback
 *
 * Google redirects the operator's browser here with a one-time code. It is
 * exchanged for a refresh token — the long-lived credential — which is stored
 * encrypted like every other secret.
 */
export async function handleGoogleCallback(req, res) {
  const { code, state, error } = req.query || {};
  try {
    if (error) throw new Error(`Google returned "${error}"`);
    if (!code || !state)
      throw new Error("Google did not return an authorization code");

    const { clientId, clientSecret } = await readGoogleClient(String(state));
    if (!clientId || !clientSecret) {
      throw new Error("This destination has no Google OAuth client configured");
    }

    const { refreshToken } = await exchangeCode({
      clientId,
      clientSecret,
      code: String(code),
      baseUrl: config.appBaseUrl,
    });

    await updateDestination(
      String(state),
      { provider: "gdrive", credentials: { refreshToken } },
      req.user?.username || "admin",
    );

    logger.info({ destinationId: String(state) }, "Google Drive authorised");
    return res
      .status(200)
      .type("html")
      .send(
        resultPage(
          "Google Drive connected",
          "This destination can now upload backups. You can close this tab.",
          true,
        ),
      );
  } catch (err) {
    logger.error({ err }, "Google Drive authorization failed");
    return res
      .status(400)
      .type("html")
      .send(resultPage("Authorization failed", err.message, false));
  }
}

export default {
  showBackups,
  handleCreateDestination,
  handleUpdateDestination,
  handleDeleteDestination,
  handleTestDestination,
  handleTestCredentials,
  handleRunBackup,
  handleListRuns,
  handleStartGoogleAuth,
  handleGoogleCallback,
};
