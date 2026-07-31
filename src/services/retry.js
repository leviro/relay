/**
 * Retry Connection System
 *
 * Robust connection retry mechanism with exponential backoff
 * - Maximum 5 retry attempts
 * - Delay increases by 5 seconds each attempt: 0s → 5s → 10s → 15s → 20s
 * - Stops immediately on "logged out" error
 */

import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { sendTelegramNotification } from "./telegram.js";

const logger = createLogger("retry");

// Retry state management
const retryState = {
  attempts: 0,
  maxAttempts: config.reconnect.maxAttempts,
  baseDelayMs: config.reconnect.baseDelayMs,
  isRetrying: false,
  lastError: null,
  timer: null,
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
 * Calculate delay for current attempt
 * Delay increases by 5 seconds each attempt: 0s → 5s → 10s → 15s → 20s
 * @param {number} attempt - Current attempt number (0-indexed)
 * @returns {number} - Delay in milliseconds
 */
export function calculateDelay(attempt) {
  // First attempt is immediate (0s), then +5s each time
  return attempt * retryState.baseDelayMs;
}

/**
 * Reset retry state
 */
export function resetRetryState() {
  retryState.attempts = 0;
  retryState.isRetrying = false;
  retryState.lastError = null;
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
    maxAttempts: retryState.maxAttempts,
    isRetrying: retryState.isRetrying,
    lastError: retryState.lastError?.message || null,
  };
}

/**
 * Handle connection failure and schedule retry if appropriate
 * @param {Error} error - The error that caused disconnection
 * @param {Function} reconnectFn - Function to call for reconnection
 * @param {Function} onLoggedOut - Callback when session is logged out
 * @returns {Promise<boolean>} - True if retry scheduled, false otherwise
 */
export async function handleConnectionFailure(error, reconnectFn, onLoggedOut) {
  retryState.lastError = error;

  // Check if logged out - stop immediately
  if (isLoggedOutError(error)) {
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

  // Check if max attempts reached
  if (retryState.attempts >= retryState.maxAttempts) {
    logger.error(
      `Maximum reconnection attempts (${retryState.maxAttempts}) reached`,
    );

    // Notify admin via Telegram
    await sendTelegramNotification(
      "⚠️ *WhatsApp Connection Failed*\n\n" +
        `Maximum reconnection attempts (${retryState.maxAttempts}) reached.\n` +
        `Last error: ${error.message}\n\n` +
        "Please check the connection from the admin panel.",
      "error",
    );

    resetRetryState();
    return false;
  }

  // Schedule retry
  const delay = calculateDelay(retryState.attempts);
  retryState.attempts++;
  retryState.isRetrying = true;

  logger.warn(
    `Scheduling reconnection attempt ${retryState.attempts}/${retryState.maxAttempts} ` +
      `in ${delay / 1000} seconds...`,
  );

  retryState.timer = setTimeout(async () => {
    logger.info(
      `Attempting reconnection (${retryState.attempts}/${retryState.maxAttempts})...`,
    );

    try {
      await reconnectFn();
      // On success, reset will be called by the connection handler
    } catch (retryError) {
      logger.error("Reconnection attempt failed:", retryError);
      // Next retry will be scheduled by the connection update handler
    }
  }, delay);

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
  logger.info("Pending retry cancelled");
}

export default {
  handleConnectionFailure,
  resetRetryState,
  getRetryState,
  isLoggedOutError,
  calculateDelay,
  cancelRetry,
};
