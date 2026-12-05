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
import { getCorrelationId } from "./requestContext.js";

/** Redirect statuses. 303 and POST→GET rewriting do not arise here: only
 *  GET/HEAD are followed at all. */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * A `lookup` that answers with addresses somebody already approved.
 *
 * This is what closes the DNS-rebinding window that `lib/ssrfGuard.js`
 * documents: without it the destination is resolved once for the check and
 * again, independently, when the socket connects — and a hostname whose owner
 * controls its DNS can answer differently the second time. Node calls this in
 * place of its own resolver, so the socket dials an address that was actually
 * checked.
 *
 * The hostname is untouched, so `Host` and the TLS SNI still carry it and a
 * virtual host or a certificate keeps matching. Only the address changes.
 *
 * @param {Array<{address: string, family: number}>} addresses
 * @returns {(hostname: string, options: object, callback: Function) => void}
 */
export function pinnedLookup(addresses) {
  return (hostname, options, callback) => {
    const wanted = options?.family;
    // Node asks for a family when the socket has already committed to one;
    // an empty match means we have nothing approved to offer it.
    const matching =
      wanted === 4 || wanted === 6
        ? addresses.filter((entry) => entry.family === wanted)
        : addresses;

    // Defer via nextTick to match Node's async `dns.lookup` contract: calling
    // back synchronously makes `http.request()` dial before the caller can
    // attach `request.on("error")`, turning an immediate `ENETUNREACH` into an
    // uncaught exception.
    if (matching.length === 0) {
      process.nextTick(
        callback,
        new Error(`No verified address for ${hostname}`),
        undefined,
        undefined,
      );
      return;
    }
    if (options?.all) {
      process.nextTick(callback, null, matching);
      return;
    }
    process.nextTick(callback, null, matching[0].address, matching[0].family);
  };
}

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
 * @param {Function} [options.lookup] a `dns.lookup` replacement — see
 *   {@link pinnedLookup}. Note it is *not* carried across a redirect: the
 *   addresses were approved for one host and say nothing about the next one,
 *   so a redirect-following caller has to re-approve. Only GET/HEAD follow
 *   redirects at all, and the SSRF-sensitive caller here is a POST.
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
    lookup,
  } = options;

  const correlationId = getCorrelationId();
  const hasRequestId = Object.keys(headers).some(
    (key) => key.toLowerCase() === "x-request-id",
  );
  const outboundHeaders =
    correlationId && !hasRequestId
      ? { ...headers, "X-Request-Id": correlationId }
      : headers;

  const deadline = Date.now() + timeoutMs;
  let target = url;

  for (let hop = 0; ; hop += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("Timed out");

    const response = await singleRequest(target, {
      method,
      headers: outboundHeaders,
      body,
      agent,
      timeoutMs: remaining,
      maxBytes,
      // Only on the first hop: see the note on `options.lookup`.
      lookup: hop === 0 ? lookup : undefined,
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
  const { method, headers, body, agent, timeoutMs, maxBytes, lookup } = options;
  const parsed = new URL(url);
  const transport = parsed.protocol === "http:" ? http : https;

  // A pinned request must not be served from the connection pool. Node keys
  // pooled sockets by host:port — the *name*, not the address — and a reused
  // socket never calls `lookup` at all, so the pin would silently apply to the
  // first delivery to a host and to none of the ones that followed. An agent
  // of our own, with keep-alive off, makes every pinned request a fresh
  // connection to an address that was checked for it. Costs one handshake per
  // webhook, which is not a rate anybody notices.
  const connectionAgent =
    agent ?? (lookup ? new transport.Agent({ keepAlive: false }) : undefined);

  return new Promise((resolve, reject) => {
    /**
     * The deadline, armed twice on purpose.
     *
     * `request.setTimeout` is documented as taking effect "once a socket is
     * assigned to this request **and is connected**". So it covers a server
     * that accepts the connection and then says nothing, and does not cover a
     * host that never completes the handshake at all: a destination that
     * black-holes the SYN — a firewall that drops rather than rejects, an
     * address that routes nowhere — waited on the operating system's own TCP
     * timeout instead, about two minutes on Linux.
     *
     * Inside a queue handler that is not a slow delivery, it is a stalled job:
     * BullMQ stops waiting and runs the same webhook a second time. So a plain
     * timer covers the connect phase and `setTimeout` still covers idleness
     * once there is a connection to be idle on.
     */
    const deadline = setTimeout(() => {
      request.destroy(new Error("Timed out"));
    }, timeoutMs);
    // Never keep the process alive for a deadline nobody is waiting on.
    deadline.unref?.();

    const succeed = (value) => {
      clearTimeout(deadline);
      resolve(value);
    };
    const failWith = (error) => {
      clearTimeout(deadline);
      reject(error);
    };

    const request = transport.request(
      parsed,
      { method, headers, agent: connectionAgent, lookup },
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
        response.on("error", failWith);
        response.on("end", () =>
          succeed({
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
    request.on("error", failWith);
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
