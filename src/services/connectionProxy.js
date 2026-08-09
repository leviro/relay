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

import https from "node:https";
import { HttpsProxyAgent } from "https-proxy-agent";
import { SocksProxyAgent } from "socks-proxy-agent";
import { config } from "../lib/config.js";
import {
  maskProxyUrl,
  normalizeProxyUrl,
  proxyUrlError,
} from "../lib/proxyUrl.js";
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

/**
 * Services that answer with the caller's own public IP, in plain text. Tried
 * in order so one being down does not read as "your proxy is broken".
 */
const IP_ECHO_URLS = [
  "https://api.ipify.org",
  "https://icanhazip.com",
  "https://ifconfig.me/ip",
];

/** Per-attempt ceiling. An operator is watching a spinner; do not hang. */
const TEST_TIMEOUT_MS = 6000;

/** Digits, dots and colons — enough to tell an IP from a captive portal's HTML. */
const IP_PATTERN = /^[0-9a-f.:]{3,45}$/i;

/**
 * A bounded GET through a specific agent (or the default one when omitted).
 *
 * `node:https` rather than `fetch`, because the proxy libraries produce
 * `http.Agent`s and undici's `fetch` ignores `agent` entirely — a fetch-based
 * test would silently measure the direct connection and report success.
 *
 * @param {string} url
 * @param {import("node:http").Agent} [agent]
 * @returns {Promise<string>}
 */
function getThroughAgent(url, agent) {
  return new Promise((resolve, reject) => {
    const request = https.get(
      url,
      { agent, headers: { "user-agent": "wa-scheduler" } },
      (response) => {
        if (response.statusCode !== 200) {
          response.resume();
          reject(new Error(`Answered ${response.statusCode}`));
          return;
        }
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
          // An IP is under 50 characters; anything longer is not an answer we
          // want to read, let alone buffer.
          if (body.length > 256) request.destroy(new Error("Answer too long"));
        });
        response.on("end", () => resolve(body.trim()));
      },
    );
    request.setTimeout(TEST_TIMEOUT_MS, () => {
      request.destroy(new Error("Timed out"));
    });
    request.on("error", reject);
  });
}

/**
 * @param {import("node:http").Agent} [agent]
 * @returns {Promise<string>} the public IP this agent's traffic comes from
 */
async function publicIpThrough(agent) {
  let lastError = new Error("No answer");
  for (const url of IP_ECHO_URLS) {
    try {
      const answer = await getThroughAgent(url, agent);
      if (IP_PATTERN.test(answer)) return answer;
      lastError = new Error("Unexpected answer");
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/**
 * What the two readings mean together. Pure, so the wording is decided in one
 * place and can be tested without a network.
 *
 * `same-ip` is deliberately not "failed": some proxies sit on the same address
 * as the server, so the honest report is "it worked, but your exit IP did not
 * change" — which is exactly what an operator using a proxy to *change* the IP
 * needs to be told.
 *
 * @param {{ok: boolean, ip?: string}} proxy
 * @param {{ok: boolean, ip?: string}} direct
 * @returns {"failed"|"same-ip"|"working"}
 */
export function proxyTestVerdict(proxy, direct) {
  if (!proxy.ok) return "failed";
  if (direct.ok && direct.ip === proxy.ip) return "same-ip";
  return "working";
}

/**
 * Prove where the connection actually comes out.
 *
 * Asks an echo service for the public IP twice — once through the proxy, once
 * directly — so the operator sees both numbers side by side. That comparison
 * is the answer to "is it really using the proxy?", which no amount of reading
 * back the saved setting can give.
 *
 * @param {string} [candidateUrl] test this address instead of the saved one,
 *   so a proxy can be checked before committing to it
 */
export async function testProxyConnection(candidateUrl) {
  const candidate = normalizeProxyUrl(candidateUrl);
  let url = candidate;

  if (candidate) {
    const problem = proxyUrlError(candidate);
    if (problem) {
      throw new Error(
        problem === "scheme"
          ? "Proxy address must start with http://, https:// or socks5://"
          : "That does not look like a valid proxy address",
      );
    }
  } else {
    ({ url } = await resolveWaProxy());
  }

  if (!url) {
    // Nothing to test — but the server's own IP is still worth reporting, since
    // that is what WhatsApp sees today.
    const direct = await publicIpThrough()
      .then((ip) => ({ ok: true, ip }))
      .catch((error) => ({ ok: false, error: error.message }));
    return { configured: false, urlMasked: null, direct, proxy: null };
  }

  const [proxy, direct] = await Promise.all([
    publicIpThrough(createProxyAgent(url))
      .then((ip) => ({ ok: true, ip }))
      .catch((error) => ({ ok: false, error: error.message })),
    publicIpThrough()
      .then((ip) => ({ ok: true, ip }))
      .catch((error) => ({ ok: false, error: error.message })),
  ]);

  return {
    configured: true,
    urlMasked: maskProxyUrl(url),
    proxy,
    direct,
    verdict: proxyTestVerdict(proxy, direct),
  };
}

export default {
  WA_PROXY_SECRET_PURPOSE,
  encryptProxyUrl,
  resolveWaProxy,
  createProxyAgent,
  describeWaProxy,
  testProxyConnection,
  proxyTestVerdict,
};
