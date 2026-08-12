/**
 * The notification centre's endpoints: the feed behind the bell, the per-type
 * switches, and push registration.
 */

import {
  NOTIFICATION_DEFAULTS,
  NOTIFICATION_GROUPS,
  NOTIFICATION_TYPE_NAMES,
} from "../events/notificationEvents.js";
import { createLogger } from "../lib/logger.js";
import {
  clientSafeMessage,
  sendError,
  sendSuccess,
} from "../lib/responseHelpers.js";
import { encryptSecret } from "../lib/secretCrypto.js";
import { PushToken } from "../models/PushToken.js";
import { getSettings, Settings, updateSettings } from "../models/Settings.js";
import {
  clearNotifications,
  listNotifications,
  markAllRead,
  markRead,
} from "../services/notifications.js";
import { FCM_SECRET_PURPOSE, resetPushAuth } from "../services/pushFcm.js";

const logger = createLogger("notifications-controller");

/** GET /notifications — the feed and the unread count for the bell. */
export async function list(req, res) {
  try {
    const data = await listNotifications({ limit: req.query?.limit });
    return sendSuccess(res, data);
  } catch (error) {
    logger.error({ err: error }, "Could not list notifications");
    return sendError(res, error, 500);
  }
}

/** POST /notifications/read — mark specific rows, or everything. */
export async function read(req, res) {
  try {
    const { ids, all } = req.body ?? {};
    const changed = all ? await markAllRead() : await markRead(ids);
    return sendSuccess(res, { changed });
  } catch (error) {
    logger.error({ err: error }, "Could not mark notifications read");
    return sendError(res, error, 500);
  }
}

/** DELETE /notifications — empty the feed. */
export async function clear(_req, res) {
  try {
    const removed = await clearNotifications();
    return sendSuccess(res, { removed }, "Notifications cleared");
  } catch (error) {
    logger.error({ err: error }, "Could not clear notifications");
    return sendError(res, error, 500);
  }
}

/**
 * GET /notifications/settings — the switches, plus what the browser needs to
 * start FCM. `webConfig` is Firebase's public browser config (it identifies
 * the project, it does not authorise sending), so serving it is expected; the
 * service-account key never leaves the server.
 */
export async function getPreferences(_req, res) {
  try {
    const settings = await getSettings();
    const stored = settings.notifications?.types;
    const types = Object.fromEntries(
      NOTIFICATION_TYPE_NAMES.map((name) => {
        const value = stored instanceof Map ? stored.get(name) : stored?.[name];
        return [
          name,
          value === undefined ? NOTIFICATION_DEFAULTS[name] : Boolean(value),
        ];
      }),
    );

    const fcm = settings.push?.fcm ?? {};
    const [deviceCount, hasKey] = await Promise.all([
      PushToken.estimatedDocumentCount(),
      hasStoredPrivateKey(),
    ]);

    return sendSuccess(res, {
      types,
      groups: NOTIFICATION_GROUPS,
      push: {
        // "Configured" means the server could actually send: a project id and
        // a client email with no signing key is a card that says "Push is set
        // up" over a service that cannot send a single message, which is
        // precisely how a silent misconfiguration stayed invisible.
        enabled: Boolean(
          fcm.enabled && fcm.projectId && fcm.clientEmail && hasKey,
        ),
        webConfig: fcm.webConfig ?? {},
        vapidKey: fcm.vapidKey ?? "",
        projectId: fcm.projectId ?? "",
        clientEmail: fcm.clientEmail ?? "",
        deviceCount,
      },
    });
  } catch (error) {
    logger.error({ err: error }, "Could not read notification settings");
    return sendError(res, error, 500);
  }
}

/** PUT /notifications/settings — switch types on and off. */
export async function updatePreferences(req, res) {
  try {
    const incoming = req.body?.types;
    if (!incoming || typeof incoming !== "object") {
      return sendError(res, "No notification types supplied", 400);
    }
    // Only known names are stored, so a typo cannot create a switch that
    // silently governs nothing.
    const types = {};
    for (const name of NOTIFICATION_TYPE_NAMES) {
      if (name in incoming) types[name] = Boolean(incoming[name]);
    }
    await updateSettings({ "notifications.types": types });
    return sendSuccess(res, { types }, "Notification settings saved");
  } catch (error) {
    logger.error({ err: error }, "Could not save notification settings");
    return sendError(res, error, 500);
  }
}

/** @returns {Promise<boolean>} whether a service-account key is already saved */
async function hasStoredPrivateKey() {
  const doc = await Settings.findOne(
    { key: "default" },
    { "push.fcm.privateKeyEncrypted": 1 },
  ).lean();
  return Boolean(doc?.push?.fcm?.privateKeyEncrypted);
}

/**
 * PUT /notifications/push — the Firebase project's details.
 *
 * A blank private key keeps the stored one, the same rule the proxy and backup
 * forms follow, so the page can be re-saved without re-pasting a secret.
 */
export async function updatePush(req, res) {
  try {
    const { enabled, projectId, clientEmail, privateKey, vapidKey, webConfig } =
      req.body ?? {};

    const fields = {
      "push.fcm.enabled": Boolean(enabled),
      "push.fcm.projectId": String(projectId ?? "").trim(),
      "push.fcm.clientEmail": String(clientEmail ?? "").trim(),
      "push.fcm.vapidKey": String(vapidKey ?? "").trim(),
      "push.fcm.webConfig":
        webConfig && typeof webConfig === "object" ? webConfig : {},
    };

    const key = String(privateKey ?? "").trim();
    if (key) {
      // Pasted from the service-account JSON, where newlines are escaped.
      fields["push.fcm.privateKeyEncrypted"] = encryptSecret(
        key.replace(/\\n/g, "\n"),
        FCM_SECRET_PURPOSE,
      );
    }

    if (fields["push.fcm.enabled"]) {
      if (!fields["push.fcm.projectId"] || !fields["push.fcm.clientEmail"]) {
        return sendError(
          res,
          "Project ID and client email are required to enable push",
          400,
        );
      }
      // `privateKeyEncrypted` is `select: false`, so ask for it explicitly —
      // enabling push with nothing to sign with would fail on every send.
      const hasKey = Boolean(key) || (await hasStoredPrivateKey());
      if (!hasKey) {
        return sendError(res, "A service account private key is required", 400);
      }
    }

    await updateSettings(fields);
    resetPushAuth();
    return sendSuccess(res, null, "Push settings saved");
  } catch (error) {
    logger.error({ err: error }, "Could not save push settings");
    return sendError(res, error, 500);
  }
}

/**
 * POST /notifications/push/token — a browser registering for push.
 *
 * Idempotent: the same browser re-registers on every load, and FCM may hand it
 * the same token for months.
 */
export async function registerToken(req, res) {
  try {
    const token = String(req.body?.token ?? "").trim();
    if (!token || token.length > 4096) {
      return sendError(res, "Invalid push token", 400);
    }
    await PushToken.findOneAndUpdate(
      { token },
      {
        $set: {
          lastSeenAt: new Date(),
          userAgent: String(req.get("user-agent") ?? "").slice(0, 300),
        },
      },
      { upsert: true },
    );
    return sendSuccess(res, null, "Device registered for notifications");
  } catch (error) {
    logger.error({ err: error }, "Could not register push token");
    return sendError(res, error, 500);
  }
}

/**
 * POST /notifications/push/test — send one push and say what happened.
 *
 * The only place in the app that reports a push result. Everywhere else it is
 * fire-and-forget by design, which also means a misconfiguration is silent:
 * the operator sets Firebase up, sees "2 devices registered", and never finds
 * out that Google is rejecting every message.
 */
export async function testPush(_req, res) {
  try {
    const { sendTestPush } = await import("../services/pushFcm.js");
    const result = await sendTestPush();
    if (!result.configured) {
      return sendError(res, "Push is not set up yet", 400);
    }
    // `result.error` is whatever `pushToBrowsers` caught — a driver message, a
    // DNS failure naming an internal host, a stack. It rides out on the
    // *success* envelope, so it never passed through `sendError`, which is the
    // one place that decides what an internal error may say to a client. Same
    // rule, applied here; `failures[].reason` is Google's own wording about
    // the caller's own token and is deliberately kept.
    return sendSuccess(res, {
      ...result,
      ...(result.error ? { error: clientSafeMessage(result.error) } : {}),
    });
  } catch (error) {
    logger.error({ err: error }, "Test push failed");
    return sendError(res, error, 500);
  }
}

/** DELETE /notifications/push/token — this browser opting out. */
export async function unregisterToken(req, res) {
  try {
    const token = String(req.body?.token ?? "").trim();
    if (token) await PushToken.deleteOne({ token });
    return sendSuccess(res, null, "Device removed");
  } catch (error) {
    logger.error({ err: error }, "Could not remove push token");
    return sendError(res, error, 500);
  }
}

export default {
  list,
  read,
  clear,
  getPreferences,
  updatePreferences,
  updatePush,
  registerToken,
  unregisterToken,
  testPush,
};
