/**
 * Socket.IO handshake authentication.
 *
 * The realtime channel carries the same data the HTTP API does — session
 * state, message contents, campaign progress — and one thing the HTTP API
 * never returns: the **WhatsApp pairing QR code**. A client that receives
 * `wa:qr` can pair its own device to the operator's WhatsApp account. So the
 * socket has to be authenticated to at least the standard the REST routes are.
 *
 * Two rules this implements that are easy to get wrong:
 *
 *  - **Authenticate in the handshake, not on the first event.** A socket that
 *    is allowed to connect and sit there is already receiving every
 *    `io.emit()` broadcast; refusing individual events afterwards is too late.
 *  - **Check the origin here, not in the `cors` option.** Socket.IO's `cors`
 *    setting only applies to the HTTP long-polling transport. Browsers do not
 *    enforce CORS on WebSocket connections at all, so `cors.origin` is not an
 *    origin restriction — `allowRequest` is where one can actually be made.
 *
 * The token is read from the same `auth_token` cookie the REST middleware
 * uses, so the browser needs no extra wiring and there is one session concept
 * rather than two.
 */

import { AUTH_COOKIE_NAME } from "../lib/authCookie.js";
import { createLogger } from "../lib/logger.js";
import { verifyToken } from "../services/auth.js";
import { isSessionCurrent } from "../services/sessionVersion.js";

const logger = createLogger("socket-auth");

/**
 * Read one cookie out of a raw `Cookie` header.
 *
 * Hand-rolled rather than importing `cookie`: that package is only present
 * here as a transitive dependency of Express and Socket.IO, and reaching into
 * one is how a working install breaks on an unrelated upgrade. The session
 * cookie is unsigned — the JWT's own signature is what authenticates it — so
 * there is nothing to verify at this layer beyond finding the value.
 *
 * @param {string|undefined} header
 * @param {string} name
 * @returns {string|null}
 */
function readCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return null; // malformed percent-encoding — treat as absent
    }
  }
  return null;
}

/**
 * @param {import("socket.io").Socket} socket
 * @returns {string|null}
 */
function tokenFromHandshake(socket) {
  const fromCookie = readCookie(
    socket.handshake.headers?.cookie,
    AUTH_COOKIE_NAME,
  );
  if (fromCookie) return fromCookie;
  // A non-browser client (a CLI, a test) can pass the same JWT explicitly.
  const provided = socket.handshake.auth?.token;
  return typeof provided === "string" && provided ? provided : null;
}

/**
 * Reject the connection unless it carries a valid session token.
 *
 * The session-version check is the same one the REST middleware runs, for the
 * same reason: a token revoked by a password change must not still be able to
 * open a socket and receive `wa:qr`. It is one point lookup per *connection*,
 * not per event.
 *
 * @param {import("socket.io").Socket} socket
 * @param {(err?: Error) => void} next
 */
export async function requireSocketAuth(socket, next) {
  const token = tokenFromHandshake(socket);
  const verified = token ? verifyToken(token) : null;
  let user = verified;

  if (verified) {
    try {
      if (!(await isSessionCurrent(verified))) user = null;
    } catch (error) {
      // Unknown, so refuse — the client retries, and a socket is not a page
      // the operator is stuck on.
      logger.warn({ err: error }, "Could not check the session version");
      return next(new Error("Authentication required"));
    }
  }

  if (!user) {
    // A handshake with **no** token is the ordinary case — a session that
    // expired, a tab left open overnight, a reconnect racing a logout — and
    // logging it as a warning filled the operator's log with something they
    // can do nothing about. A handshake carrying a token that failed
    // verification is different: that is a forged or tampered one, and stays
    // at warn.
    const level = token ? "warn" : "debug";
    logger[level](
      { address: socket.handshake.address, hadToken: Boolean(token) },
      token
        ? "Rejected a socket connection with an invalid token"
        : "Rejected an unauthenticated socket connection",
    );
    // The message reaches the client's `connect_error` handler, so the SPA can
    // tell "not logged in" apart from "server unreachable".
    return next(new Error("Authentication required"));
  }

  socket.data.user = user;
  return next();
}

function isLoopbackOrPrivateHost(hostname) {
  const host = String(hostname || "")
    .replace(/^\[|\]$/g, "")
    .toLowerCase();
  if (host === "localhost" || host === "::1") return true;
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const parts = match.slice(1).map(Number);
  if (parts.some((part) => part > 255)) return false;
  const [a, b] = parts;
  if (a === 127 || a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/**
 * Whether a browser `Origin` may read a credentialed response.
 *
 * Production compares the whole origin string to the configured allowlist.
 * An empty allowlist is development: a Vite server on any port, on this
 * machine or the LAN, has to connect. Reflecting every origin there would
 * let any site read the dashboard while the operator is signed in.
 *
 * A missing origin is a non-browser client. The same-origin policy never
 * applied to it, and it still has to pass authentication.
 *
 * @param {string|undefined} origin
 * @param {string[]} [allowedOrigins]
 * @returns {boolean}
 */
export function isPermittedOrigin(origin, allowedOrigins) {
  if (!origin) return true;
  const allowed = (allowedOrigins || []).filter(Boolean);
  if (allowed.includes(origin)) return true;
  if (allowed.length > 0) return false;
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    return isLoopbackOrPrivateHost(url.hostname);
  } catch {
    return false;
  }
}

/**
 * `allowRequest` handler that enforces the origin allowlist for **both**
 * transports, since `cors` only covers polling.
 *
 * @param {string[]} allowedOrigins exact origin strings
 * @returns {(req: import("node:http").IncomingMessage, callback: (err: string|null, success: boolean) => void) => void}
 */
export function originGuard(allowedOrigins) {
  return (req, callback) => {
    const origin = req.headers.origin;
    if (isPermittedOrigin(origin, allowedOrigins)) {
      return callback(null, true);
    }
    logger.warn(
      { origin },
      "Rejected a socket connection from an unlisted origin",
    );
    return callback("origin_not_allowed", false);
  };
}

export default { requireSocketAuth, originGuard, isPermittedOrigin };
