/**
 * Firebase Cloud Messaging — the only path that reaches a browser whose tab is
 * closed.
 *
 * Everything else in the notification system works without this: the feed, the
 * bell counter and the popups an open tab raises all ride Socket.IO. FCM adds
 * the one thing a socket cannot do, and costs the operator a Firebase project
 * to set up, so it is entirely optional and off until configured.
 *
 * Signed by hand rather than with `firebase-admin`: the HTTP v1 API wants an
 * OAuth2 token from a service-account JWT, which is ~40 lines of `node:crypto`
 * against a 10 MB dependency that pulls in gRPC. The same trade this repo
 * already makes for S3's SigV4 and Drive's OAuth.
 */

import crypto from "node:crypto";
import { createLogger } from "../lib/logger.js";
import { decryptSecret } from "../lib/secretCrypto.js";
import { PushToken } from "../models/PushToken.js";
import { getSettings } from "../models/Settings.js";

const logger = createLogger("push-fcm");

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const REQUEST_TIMEOUT_MS = 10000;

/** The scrypt purpose for the stored service-account private key. */
export const FCM_SECRET_PURPOSE = "fcm-private-key";

/** Access tokens last an hour; re-minting one per notification would be silly. */
let cachedToken = null;

function base64Url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * A service-account assertion, exchanged below for an access token.
 *
 * @param {{clientEmail: string, privateKey: string}} credentials
 * @param {number} now seconds since the epoch
 */
function signAssertion({ clientEmail, privateKey }, now) {
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(
    JSON.stringify({
      iss: clientEmail,
      scope: FCM_SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    }),
  );
  const signature = crypto
    .createSign("RSA-SHA256")
    .update(`${header}.${claims}`)
    .sign(privateKey);
  return `${header}.${claims}.${base64Url(signature)}`;
}

/**
 * @param {{clientEmail: string, privateKey: string}} credentials
 * @returns {Promise<string>} a bearer token for the FCM v1 API
 */
async function accessToken(credentials) {
  const now = Math.floor(Date.now() / 1000);
  // A minute of slack, so a token cannot expire between here and the send.
  if (cachedToken && cachedToken.expiresAt > now + 60) return cachedToken.value;

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: signAssertion(credentials, now),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) {
    throw new Error(
      body.error_description || body.error || "Could not authenticate with FCM",
    );
  }
  cachedToken = {
    value: body.access_token,
    expiresAt: now + (Number(body.expires_in) || 3600),
  };
  return cachedToken.value;
}

/**
 * The operator's configuration, or null when push is not set up.
 *
 * @returns {Promise<{projectId: string, clientEmail: string, privateKey: string}|null>}
 */
async function loadCredentials() {
  const settings = await getSettings();
  const fcm = settings.push?.fcm;
  if (
    !fcm?.enabled ||
    !fcm.projectId ||
    !fcm.clientEmail ||
    !fcm.privateKeyEncrypted
  ) {
    return null;
  }
  try {
    return {
      projectId: fcm.projectId,
      clientEmail: fcm.clientEmail,
      privateKey: decryptSecret(fcm.privateKeyEncrypted, FCM_SECRET_PURPOSE),
    };
  } catch {
    // SESSION_SECRET changed since the key was saved.
    logger.warn("Stored FCM key cannot be read — re-save it in Settings");
    return null;
  }
}

/** True when push is configured well enough to attempt a send. */
export async function isPushConfigured() {
  return (await loadCredentials()) !== null;
}

/**
 * Send one notification to every registered browser.
 *
 * Never throws: push is the optional half of a notification that has already
 * been stored and broadcast, so a Firebase outage must not fail the send that
 * triggered it — the same rule the webhook and mirroring paths follow.
 *
 * @param {{title: string, body: string, link?: string, type: string}} notification
 */
export async function pushToBrowsers(notification) {
  try {
    const credentials = await loadCredentials();
    if (!credentials) return { sent: 0, skipped: true };

    const tokens = await PushToken.find({}, { token: 1 }).lean();
    if (tokens.length === 0) return { sent: 0, skipped: true };

    const bearer = await accessToken(credentials);
    const endpoint = `https://fcm.googleapis.com/v1/projects/${credentials.projectId}/messages:send`;

    let sent = 0;
    const stale = [];
    for (const { token } of tokens) {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${bearer}`,
          "Content-Type": "application/json",
        },
        // A `data`-only message: the service worker renders it, which is what
        // lets every notification carry the app's own icon and name rather
        // than whatever default the browser would pick.
        body: JSON.stringify({
          message: {
            token,
            data: {
              title: String(notification.title ?? ""),
              body: String(notification.body ?? ""),
              link: String(notification.link ?? "/"),
              type: String(notification.type ?? ""),
            },
            webpush: {
              headers: { Urgency: "high", TTL: "3600" },
              fcmOptions: { link: notification.link || "/" },
            },
          },
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (response.ok) {
        sent++;
        continue;
      }
      // 404/403 mean the browser dropped the registration (cleared storage,
      // uninstalled the PWA). Collect and delete rather than retry forever.
      if (response.status === 404 || response.status === 403) stale.push(token);
      else {
        const detail = await response.text().catch(() => "");
        logger.warn(
          { status: response.status, detail: detail.slice(0, 200) },
          "FCM send rejected",
        );
      }
    }

    if (stale.length > 0) {
      await PushToken.deleteMany({ token: { $in: stale } });
      logger.info(`Removed ${stale.length} stale push registration(s)`);
    }
    return { sent, skipped: false };
  } catch (error) {
    logger.error({ err: error }, "Push notification failed");
    return { sent: 0, skipped: true };
  }
}

/** Drops the cached access token — used when the credentials change. */
export function resetPushAuth() {
  cachedToken = null;
}

export default {
  pushToBrowsers,
  isPushConfigured,
  resetPushAuth,
  FCM_SECRET_PURPOSE,
};
