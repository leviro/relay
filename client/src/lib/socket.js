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

socket.on("connect_error", (error) => {
  if (error?.message === "Authentication required") {
    socket.disconnect();
    window.dispatchEvent(new Event("wa:auth-required"));
  }
});

export default socket;
