/**
 * Reconnecting the WhatsApp socket.
 *
 * Baileys' contract is one line: **when the socket closes, open a new one
 * unless the reason was `loggedOut`.** Everything else — a dropped Wi-Fi, a
 * server-side 503, the `restartRequired` WhatsApp sends right after pairing —
 * is a transport event, not a decision. The credentials are still good and
 * nothing but a reconnect is required.
 *
 * So there is no attempt ceiling here. A scheduler whose socket is down stops
 * sending, and "gave up after five tries, waiting for a human to click
 * Connect" is indistinguishable from the app being broken — at 3am it *is*
 * the app being broken. It backs off instead: fast at first, then slower, up
 * to a ceiling, forever. `MAX_RECONNECT_ATTEMPTS` still matters, but it is now
 * the point at which the operator is *told* it is still down, not the point at
 * which trying stops.
 *
 * The two things that do stop it are a logout (a QR scan is genuinely needed)
 * and an explicit `cancelRetry()` from a deliberate disconnect.
 */

import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { sendTelegramNotification } from "./telegram.js";

const logger = createLogger("retry");

/**
 * Baileys' `restartRequired`. WhatsApp closes the socket itself and expects an
 * immediate new one — most often right after a successful pairing, where a
 * five-second pause would just be five seconds of an unusable session.
 */
const RESTART_REQUIRED = 515;

/** The longest gap between attempts. Beyond this, backing off further buys nothing. */
const MAX_DELAY_MS = 5 * 60 * 1000;

/**
 * How far either side of the computed delay an attempt may land.
 *
 * Several installations that lost the same upstream — a WhatsApp incident, a
 * shared proxy, a network blip in one datacentre — otherwise back off in
 * lockstep and retry in a synchronized wave, which is what turns a brief
 * outage into a sustained one. ±25% rather than full jitter because the
 * Connections page prints the time to the next attempt, and a number that
 * jumps between 0 and the ceiling reads as a bug.
 */
const JITTER_RATIO = 0.25;

// Retry state management
const retryState = {
  attempts: 0,
  attemptsBeforeAlert: config.reconnect.maxAttempts,
  baseDelayMs: config.reconnect.baseDelayMs,
  isRetrying: false,
  lastError: null,
  timer: null,
  // When the pending attempt will actually fire. Recomputing it from the
  // attempt counter was wrong by one step: the counter is incremented after
  // the delay is chosen, so the page showed the *next* attempt's delay rather
  // than the pending one's — and after jitter it could not be recomputed at
  // all.
  nextAttemptAt: null,
  alerted: false,
};

/**
 * Check if error indicates session was logged out
 * @param {Error} error - The error to check
 * @returns {boolean} - True if logged out
 */
export function isLoggedOutError(error) {
  const errorMessage = error?.message?.toLowerCase() || "";
  const errorOutput = error?.output?.statusCode;

  // Baileys DisconnectReason.loggedOut = 401
  if (errorOutput === 401) return true;

  // Check error message patterns
  const loggedOutPatterns = [
    "logged out",
    "logout",
    "device has been removed",
    "removed from linked devices",
  ];

  return loggedOutPatterns.some((pattern) => errorMessage.includes(pattern));
}

/**
 * How long to wait before attempt `attempt` (0-indexed).
 *
 * Doubling rather than the old fixed +5s: the point of backing off is to stop
 * hammering a service that is down, and a linear ramp that tops out at twenty
 * seconds never really does. Capped so a connection that has been down all
 * night still retries every five minutes rather than every four hours.
 *
 * The first attempt is immediate — most closes are a single dropped frame and
 * come straight back.
 *
 * @param {number} attempt - Current attempt number (0-indexed)
 * @returns {number} - Delay in milliseconds
 */
export function calculateDelay(attempt) {
  if (attempt <= 0) return 0;
  const delay = retryState.baseDelayMs * 2 ** (attempt - 1);
  return Math.min(delay, MAX_DELAY_MS);
}

/**
 * Spread the computed delay so a fleet does not reconnect in unison.
 *
 * Zero stays zero — the immediate first attempt and `restartRequired` are
 * deliberate, not values to scatter.
 *
 * @param {number} delay
 * @returns {number}
 */
export function applyJitter(delay) {
  if (delay <= 0) return 0;
  const spread = delay * JITTER_RATIO;
  const jittered = delay - spread + Math.random() * spread * 2;
  return Math.max(0, Math.round(jittered));
}

/**
 * Reset retry state
 */
export function resetRetryState() {
  retryState.attempts = 0;
  retryState.isRetrying = false;
  retryState.lastError = null;
  retryState.alerted = false;
  retryState.nextAttemptAt = null;
  if (retryState.timer) {
    clearTimeout(retryState.timer);
    retryState.timer = null;
  }
  logger.info("Retry state reset");
}

/**
 * Get current retry state
 * @returns {Object} - Current retry state
 */
export function getRetryState() {
  return {
    attempts: retryState.attempts,
    // Kept under the old name so the session DTO and the Connections page do
    // not have to change: it is what the page prints as "attempt N of M", and
    // it is still the number that matters — after it, the operator is told.
    maxAttempts: retryState.attemptsBeforeAlert,
    isRetrying: retryState.isRetrying,
    // Measured against the attempt that is actually pending, not recomputed
    // from a counter that has already moved on.
    nextAttemptInMs:
      retryState.isRetrying && retryState.nextAttemptAt !== null
        ? Math.max(0, retryState.nextAttemptAt - Date.now())
        : null,
    lastError: retryState.lastError?.message || null,
  };
}

/**
 * Handle connection failure and schedule the next attempt.
 *
 * Returns false only when the session is genuinely finished (logged out);
 * every other close schedules another attempt and returns true.
 *
 * @param {Error} error - The error that caused disconnection
 * @param {Function} reconnectFn - Function to call for reconnection
 * @param {Function} onLoggedOut - Callback when session is logged out
 * @param {{statusCode?: number|null}} [options]
 * @returns {Promise<boolean>} - True if a retry was scheduled
 */
export async function handleConnectionFailure(
  error,
  reconnectFn,
  onLoggedOut,
  { statusCode = null } = {},
) {
  retryState.lastError = error;

  // Logged out is the one terminal state: the credentials are gone, and
  // reconnecting with them would only produce the same 401 forever.
  if (isLoggedOutError(error) || statusCode === 401) {
    logger.warn(
      "Session logged out detected - stopping all reconnection attempts",
    );

    resetRetryState();

    // Notify admin via Telegram
    await sendTelegramNotification(
      "🚫 *WhatsApp Session Logged Out*\n\n" +
        "The session has been logged out from the device.\n" +
        "Please reconnect from the admin panel.",
      "error",
    );

    // Call logged out callback
    if (onLoggedOut) {
      await onLoggedOut();
    }

    return false;
  }

  // A pending attempt already covers this close — a socket can emit more than
  // one `close` for the same failure, and two timers would open two sockets.
  if (retryState.timer) {
    logger.debug("Reconnection already scheduled, ignoring duplicate close");
    return true;
  }

  const delay =
    statusCode === RESTART_REQUIRED
      ? 0
      : applyJitter(calculateDelay(retryState.attempts));
  retryState.attempts++;
  retryState.isRetrying = true;
  retryState.nextAttemptAt = Date.now() + delay;

  // Told once, when it stops looking like a blip. Every attempt after that is
  // a log line — an alert per attempt, forever, is not a warning, it is noise.
  if (
    !retryState.alerted &&
    retryState.attempts > retryState.attemptsBeforeAlert
  ) {
    retryState.alerted = true;
    await sendTelegramNotification(
      "⚠️ *WhatsApp Still Disconnected*\n\n" +
        `${retryState.attempts} reconnection attempts so far.\n` +
        `Last error: ${error?.message || "unknown"}\n\n` +
        "Reconnection continues automatically; check the admin panel if this persists.",
      "error",
    );
  }

  logger.warn(
    `Scheduling reconnection attempt ${retryState.attempts} in ${delay / 1000}s`,
  );

  retryState.timer = setTimeout(async () => {
    retryState.timer = null;
    retryState.nextAttemptAt = null;
    logger.info(`Attempting reconnection (${retryState.attempts})...`);

    try {
      await reconnectFn();
      // On success `resetRetryState` is called by the connection handler.
    } catch (retryError) {
      // `{ err }`, not a second positional argument: Pino reads the first
      // argument as the merged object, so passing the Error as a message
      // parameter dropped its stack and its status code from the log line.
      logger.error({ err: retryError }, "Reconnection attempt failed");
      // A throw here means no socket was created, so no `close` event will
      // arrive to schedule the next attempt — this has to do it itself, or the
      // loop ends silently on the first synchronous failure.
      await handleConnectionFailure(retryError, reconnectFn, onLoggedOut);
    }
  }, delay);
  // Never hold the process open for a reconnect timer.
  retryState.timer.unref?.();

  return true;
}

/**
 * Cancel any pending retry
 */
export function cancelRetry() {
  if (retryState.timer) {
    clearTimeout(retryState.timer);
    retryState.timer = null;
  }
  retryState.isRetrying = false;
  retryState.nextAttemptAt = null;
  logger.info("Pending retry cancelled");
}

export default {
  handleConnectionFailure,
  resetRetryState,
  getRetryState,
  isLoggedOutError,
  calculateDelay,
  applyJitter,
  cancelRetry,
};
