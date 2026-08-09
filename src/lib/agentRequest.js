/**
 * An HTTP(S) request that actually honours a proxy agent.
 *
 * `fetch` does not. Node's global `fetch` is undici, and undici ignores the
 * `agent` option entirely — it only understands its own `dispatcher`. The
 * proxy libraries this app uses (`https-proxy-agent`, `socks-proxy-agent`)
 * produce `http.Agent`s, so every `fetch` call that passed one was silently
 * making a direct connection. For a request to WhatsApp's own CDN that is not
 * a cosmetic bug: it exposes the server's real IP alongside a session the
 * operator configured a proxy to keep elsewhere, which is the single thing the
 * proxy exists to prevent. `connectionProxy.js` already documents this trap for
 * its own IP check; this module is the general form.
 *
 * So: `node:https` (or `node:http`), which takes an `agent` and means it.
 * What `fetch` gave us for free and is reimplemented here, because dropping any
 * of it would be a regression:
 *
 * - **Redirects.** Followed for GET/HEAD only, capped, and only to http(s).
 *   A profile-picture URL redirects to a regional CDN often enough that not
 *   following would look like "some avatars don't load".
 * - **A deadline**, spanning every hop rather than resetting on each one.
 *   Inside a queue handler an unbounded await means BullMQ declares the job
 *   stalled and runs it twice.
 * - **A byte ceiling** enforced while streaming, not after. Checking
 *   `content-length` alone trusts the sender about how much it is about to
 *   send.
 */

import http from "node:http";
import https from "node:https";

/** Redirect statuses. 303 and POST→GET rewriting do not arise here: only
 *  GET/HEAD are followed at all. */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export class ResponseTooLargeError extends Error {
  /** @param {number} limit */
  constructor(limit) {
    super(`Response exceeded ${limit} bytes`);
    this.name = "ResponseTooLargeError";
    this.code = "response_too_large";
  }
}

/**
 * @typedef {object} AgentResponse
 * @property {number} statusCode
 * @property {Record<string, string|string[]|undefined>} headers
 * @property {Buffer} body
 * @property {string} url the URL that finally answered, after any redirects
 */

/**
 * @param {string} url
 * @param {object} [options]
 * @param {string} [options.method]
 * @param {Record<string, string>} [options.headers]
 * @param {Buffer|string} [options.body]
 * @param {import("node:http").Agent|null} [options.agent] the proxy agent, or
 *   null/undefined to use Node's default (a direct connection)
 * @param {number} [options.timeoutMs] deadline for the whole exchange
 * @param {number} [options.maxBytes] ceiling on the response body
 * @param {number} [options.maxRedirects]
 * @returns {Promise<AgentResponse>}
 */
export async function requestThroughAgent(url, options = {}) {
  const {
    method = "GET",
    headers = {},
    body,
    agent,
    timeoutMs = 30_000,
    maxBytes = Number.POSITIVE_INFINITY,
    maxRedirects = 3,
  } = options;

  const deadline = Date.now() + timeoutMs;
  let target = url;

  for (let hop = 0; ; hop += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("Timed out");

    const response = await singleRequest(target, {
      method,
      headers,
      body,
      agent,
      timeoutMs: remaining,
      maxBytes,
    });

    const location = response.headers.location;
    const followable =
      REDIRECT_STATUSES.has(response.statusCode) &&
      typeof location === "string" &&
      (method === "GET" || method === "HEAD") &&
      hop < maxRedirects;
    if (!followable) return response;

    const next = new URL(location, target);
    if (next.protocol !== "https:" && next.protocol !== "http:") {
      // A redirect names the next request's destination, and this one is not
      // something to make blindly.
      throw new Error(`Refusing to follow a ${next.protocol} redirect`);
    }
    target = next.toString();
  }
}

/**
 * One hop, no redirect handling.
 *
 * @param {string} url
 * @param {object} options
 * @returns {Promise<AgentResponse>}
 */
function singleRequest(url, options) {
  const { method, headers, body, agent, timeoutMs, maxBytes } = options;
  const parsed = new URL(url);
  const transport = parsed.protocol === "http:" ? http : https;

  return new Promise((resolve, reject) => {
    const request = transport.request(
      parsed,
      { method, headers, agent: agent ?? undefined },
      (response) => {
        const chunks = [];
        let received = 0;

        response.on("data", (chunk) => {
          received += chunk.length;
          if (received > maxBytes) {
            // Destroying the request (not just the response) tears down the
            // socket, so a sender that ignores us stops costing bandwidth.
            request.destroy(new ResponseTooLargeError(maxBytes));
            return;
          }
          chunks.push(chunk);
        });
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            statusCode: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks),
            url,
          }),
        );
      },
    );

    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error("Timed out"));
    });
    request.on("error", reject);
    if (body !== undefined) request.write(body);
    request.end();
  });
}

/**
 * The `content-type` without its parameters, lower-cased.
 *
 * @param {AgentResponse} response
 * @returns {string}
 */
export function contentType(response) {
  const raw = response?.headers?.["content-type"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return String(value ?? "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
}

export default { requestThroughAgent, contentType, ResponseTooLargeError };
