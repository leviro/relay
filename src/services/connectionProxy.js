/**
 * Which proxy the WhatsApp connection should leave through, and the agent
 * that implements it.
 *
 * There is one source of truth: the Settings document. A saved proxy URL is
 * used; an empty one means connect directly. `.env`'s `WA_PROXY_URL` is only a
 * first-run convenience — the first time the app looks and finds the proxy has
 * never been set up, it copies that value into the database and never reads
 * `.env` for the proxy again. So an operator manages everything from the
 * Settings page and never has to touch the `.env` file.
 *
 * The worker resolves this fresh on every (re)connect, which is what makes
 * "save, then reconnect" the whole update story. An unusable proxy throws
 * instead of degrading: silently connecting directly would expose the real IP,
 * which is the one thing the operator configured a proxy to avoid.
 */

import { HttpsProxyAgent } from "https-proxy-agent";
import { SocksProxyAgent } from "socks-proxy-agent";
import { config } from "../lib/config.js";
import { maskProxyUrl, proxyUrlError } from "../lib/proxyUrl.js";
import { decryptSecret, encryptSecret } from "../lib/secretCrypto.js";
import { getSettings, updateSettings } from "../models/Settings.js";

/** The scrypt salt purpose for the stored proxy URL. */
export const WA_PROXY_SECRET_PURPOSE = "wa-proxy-url";

export function encryptProxyUrl(url) {
  return encryptSecret(url, WA_PROXY_SECRET_PURPOSE);
}

/**
 * Return the settings, seeding the proxy from `.env` the first time.
 *
 * The `initialized` flag is what makes this a one-time copy: once it is set,
 * clearing the proxy in the UI stays cleared and is never re-seeded from
 * `.env` on the next boot. Idempotent, so it is safe for both the API and the
 * worker process to call.
 *
 * @returns {Promise<object>} the (possibly just-seeded) settings document
 */
async function getSettingsWithProxySeed() {
  const settings = await getSettings();
  if (settings.waProxy?.initialized) return settings;

  const fields = { "waProxy.initialized": true };
  if (config.whatsapp.proxyUrl) {
    fields["waProxy.urlEncrypted"] = encryptProxyUrl(config.whatsapp.proxyUrl);
  }
  return updateSettings(fields);
}

/**
 * The stored proxy URL in plain text, or null for "connect directly".
 *
 * @param {object} settings a settings document
 * @returns {string|null}
 */
function storedProxyUrl(settings) {
  const stored = settings.waProxy?.urlEncrypted;
  if (!stored) return null;
  try {
    return decryptSecret(stored, WA_PROXY_SECRET_PURPOSE);
  } catch {
    // Decryption fails when SESSION_SECRET changed since the URL was saved.
    throw new Error(
      "Stored WhatsApp proxy URL cannot be read (SESSION_SECRET changed?) — set it again in Settings",
    );
  }
}

/**
 * The effective proxy for the next connection attempt.
 *
 * @returns {Promise<{url: string|null}>} `url` null means connect directly
 */
export async function resolveWaProxy() {
  const settings = await getSettingsWithProxySeed();
  return { url: storedProxyUrl(settings) };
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
 * The Settings page's view: whether a proxy is set and its masked URL — a
 * stored password never travels back to the browser.
 *
 * @returns {Promise<{enabled: boolean, urlMasked: string|null}>}
 */
export async function describeWaProxy() {
  const settings = await getSettingsWithProxySeed();
  let urlMasked = null;
  if (settings.waProxy?.urlEncrypted) {
    try {
      urlMasked = maskProxyUrl(
        decryptSecret(settings.waProxy.urlEncrypted, WA_PROXY_SECRET_PURPOSE),
      );
    } catch {
      // Undecryptable (rotated SESSION_SECRET): the page shows no proxy and
      // the operator sets it again.
    }
  }
  return { enabled: Boolean(urlMasked), urlMasked };
}

export default {
  WA_PROXY_SECRET_PURPOSE,
  encryptProxyUrl,
  resolveWaProxy,
  createProxyAgent,
  describeWaProxy,
};
