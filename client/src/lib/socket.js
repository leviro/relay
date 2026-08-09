import { io } from "socket.io-client";

/**
 * The realtime connection.
 *
 * The server authenticates the handshake from the same `auth_token` session
 * cookie the REST calls use, so `withCredentials` has to be on — without it
 * the polling transport omits cookies on the upgrade request and every
 * connection is rejected.
 *
 * A rejected handshake is not a transient network problem, so it must not be
 * retried forever: it means the session expired, and the app should send the
 * user to the login page the same way a 401 from `apiJson` does.
 */
const socket = io({ autoConnect: false, withCredentials: true });

/**
 * Set once the server has told us this browser has no session.
 *
 * Every page calls `socket.connect()` on mount, so without this a stale
 * session produced one rejected handshake per navigation — a log full of
 * "Rejected an unauthenticated socket connection" that says nothing except
 * that the operator needs to log in, which the redirect already told them.
 * Cleared on the next successful connection.
 */
let authenticationFailed = false;

socket.on("connect", () => {
  authenticationFailed = false;
});

socket.on("connect_error", (error) => {
  if (error?.message === "Authentication required") {
    authenticationFailed = true;
    socket.disconnect();
    window.dispatchEvent(new Event("wa:auth-required"));
  }
});

// Logging in again is a fresh chance, so the block lifts with the redirect.
window.addEventListener("wa:auth-restored", () => {
  authenticationFailed = false;
});

const connect = socket.connect.bind(socket);
socket.connect = (...args) => {
  if (authenticationFailed) return socket;
  return connect(...args);
};

export default socket;
