/**
 * Initialize a shared Socket.io client on window.socket.
 * Loaded after /socket.io/socket.io.js so `io` is defined.
 */
if (typeof io === "function" && !window.socket) {
  window.socket = io({ autoConnect: true, reconnectionAttempts: 10 });
}
