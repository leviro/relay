/**
 * The WhatsApp Web version a new socket announces in its handshake.
 *
 * Baileys ships with a fixed version, and `fetchLatestBaileysVersion` reads
 * the one committed to Baileys' own GitHub repository, which is the same
 * number. WhatsApp retires old versions: a socket announcing one is closed
 * with status 405 before the QR code. So the version is read from
 * web.whatsapp.com itself, the way Baileys' `fetchLatestWaWebVersion` does it.
 *
 * Baileys' helper is not used because it calls the global `fetch`, which
 * ignores the proxy's `http.Agent` (see `lib/agentRequest.js`). This request
 * goes to a WhatsApp host right before the socket does, so it has to leave
 * through the same address: `requestThroughAgent` with the socket's agent.
 *
 * A fetched version is reused for one hour, so the reconnect loop does not
 * download sw.js on every attempt. A failed fetch is not cached: the next
 * connect tries again. Until then the last fetched version is used, and
 * Baileys' bundled one only when nothing was ever fetched.
 */
import { DEFAULT_CONNECTION_CONFIG } from "baileys";
import { requestThroughAgent } from "../../lib/agentRequest.js";

const SW_URL = "https://web.whatsapp.com/sw.js";
// The same pattern and headers as Baileys' fetchLatestWaWebVersion.
const CLIENT_REVISION = /\\?"client_revision\\?":\s*(\d+)/;
const HEADERS = {
  "sec-fetch-site": "none",
  "user-agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};
const FETCH_TIMEOUT_MS = 10_000;
// sw.js is about 16 KB; anything near 1 MB is not the file we asked for.
const MAX_BYTES = 1024 * 1024;
const CACHE_TTL_MS = 60 * 60 * 1000;

let lastFetched = null; // { version, fetchedAt }

/**
 * @param {import("node:http").Agent|null} agent the socket's proxy agent, or
 *   null for a direct connection
 * @returns {Promise<[number, number, number]>}
 */
export async function fetchWaWebVersion(agent) {
  const response = await requestThroughAgent(SW_URL, {
    agent,
    headers: HEADERS,
    timeoutMs: FETCH_TIMEOUT_MS,
    maxBytes: MAX_BYTES,
  });
  if (response.statusCode !== 200) {
    throw new Error(`web.whatsapp.com answered HTTP ${response.statusCode}`);
  }
  const match = response.body.toString("utf8").match(CLIENT_REVISION);
  if (!match) throw new Error("sw.js has no client_revision");
  return [2, 3000, Number(match[1])];
}

/**
 * @param {object} options
 * @param {import("node:http").Agent|null} [options.agent]
 * @param {{info: Function, warn: Function}} options.logger
 * @param {typeof fetchWaWebVersion} [options.fetchVersion] injectable for tests
 * @param {() => number} [options.now]
 * @returns {Promise<[number, number, number]>}
 */
export async function resolveWaVersion({
  agent = null,
  logger,
  fetchVersion = fetchWaWebVersion,
  now = Date.now,
}) {
  if (lastFetched && now() - lastFetched.fetchedAt < CACHE_TTL_MS) {
    return lastFetched.version;
  }

  try {
    const version = await fetchVersion(agent);
    lastFetched = { version, fetchedAt: now() };
    logger.info(`Using WhatsApp Web version ${version.join(".")}`);
    return version;
  } catch (error) {
    if (lastFetched) {
      logger.warn(
        `Could not fetch the WhatsApp Web version (${error.message}). Reusing ${lastFetched.version.join(".")}.`,
      );
      return lastFetched.version;
    }
    const fallback = DEFAULT_CONNECTION_CONFIG.version;
    logger.warn(
      `Could not fetch the WhatsApp Web version (${error.message}). Using the Baileys default ${fallback.join(".")}, which WhatsApp may refuse with 405.`,
    );
    return fallback;
  }
}

/** Test hook: forget the cached version. */
export function resetWaVersionCache() {
  lastFetched = null;
}
