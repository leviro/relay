/**
 * Which proxy the WhatsApp connection should leave through, and the agent
 * that implements it.
 *
 * Two sources, one precedence: the Settings document decides (`custom` URL or
 * forced-`direct`), and only its default mode (`env`) falls through to
 * `WA_PROXY_URL` from `.env` — so the dashboard can always override the
 * server's initial configuration without touching the box.
 *
 * The worker resolves this fresh on every (re)connect, which is what makes
 * "save, then reconnect" the whole update story. An unusable proxy throws
 * instead of degrading: silently connecting direct would expose the real IP,
 * which is the one thing the operator configured a proxy to avoid.
 */

import { HttpsProxyAgent } from "https-proxy-agent";
import { SocksProxyAgent } from "socks-proxy-agent";
import { config } from "../lib/config.js";
import { maskProxyUrl, proxyUrlError } from "../lib/proxyUrl.js";
import { decryptSecret, encryptSecret } from "../lib/secretCrypto.js";
import { getSettings } from "../models/Settings.js";

/** The scrypt salt purpose for the stored custom URL. */
export const WA_PROXY_SECRET_PURPOSE = "wa-proxy-url";

export function encryptProxyUrl(url) {
  return encryptSecret(url, WA_PROXY_SECRET_PURPOSE);
}

/**
 * The effective proxy for the next connection attempt.
 *
 * @returns {Promise<{url: string|null, source: "settings"|"env"}>} `url` null
 *   means connect directly
 */
export async function resolveWaProxy() {
  const settings = await getSettings();
  const mode = settings.waProxy?.mode || "env";

  if (mode === "direct") return { url: null, source: "settings" };

  if (mode === "custom") {
    const stored = settings.waProxy?.urlEncrypted;
    if (!stored) {
      // The save endpoint refuses `custom` without a URL, so this state means
      // the document was edited by hand — direct is not a safe guess here.
      throw new Error(
        "WhatsApp proxy is set to a custom URL but none is stored — re-save it in Settings",
      );
    }
    try {
      return {
        url: decryptSecret(stored, WA_PROXY_SECRET_PURPOSE),
        source: "settings",
      };
    } catch {
      // Decryption fails when SESSION_SECRET changed since the URL was saved.
      throw new Error(
        "Stored WhatsApp proxy URL cannot be decrypted (SESSION_SECRET changed?) — re-save it in Settings",
      );
    }
  }

  return { url: config.whatsapp.proxyUrl, source: "env" };
}

/**
 * @param {string} url a validated proxy URL
 * @returns {import("node:http").Agent} an agent usable both as Baileys'
 *   WebSocket `agent` and its media `fetchAgent`
 */
export function createProxyAgent(url) {
  const problem = proxyUrlError(url);
  if (problem) {
    throw new Error(
      `WhatsApp proxy URL is not usable (${problem}): ${maskProxyUrl(url) ?? "unparseable"}`,
    );
  }
  const scheme = new URL(url).protocol;
  return scheme === "http:" || scheme === "https:"
    ? new HttpsProxyAgent(url)
    : new SocksProxyAgent(url);
}

/**
 * The Settings page's view of the configuration: modes and masked URLs only —
 * a stored password never travels back to the browser.
 */
export async function describeWaProxy() {
  const settings = await getSettings();
  const mode = settings.waProxy?.mode || "env";

  let customUrlMasked = null;
  if (settings.waProxy?.urlEncrypted) {
    try {
      customUrlMasked = maskProxyUrl(
        decryptSecret(settings.waProxy.urlEncrypted, WA_PROXY_SECRET_PURPOSE),
      );
    } catch {
      // Undecryptable (rotated SESSION_SECRET): the page shows the field as
      // empty and the operator re-saves.
    }
  }

  return {
    mode,
    customUrlMasked,
    envUrlMasked: maskProxyUrl(config.whatsapp.proxyUrl),
    envConfigured: Boolean(config.whatsapp.proxyUrl),
  };
}

export default {
  WA_PROXY_SECRET_PURPOSE,
  encryptProxyUrl,
  resolveWaProxy,
  createProxyAgent,
  describeWaProxy,
};
