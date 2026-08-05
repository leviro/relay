/**
 * Telegram Notification Module
 *
 * Send notifications to admin via Telegram
 */

import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("telegram");

/**
 * Send a Telegram notification (secure - prevents token exposure in logs)
 *
 * Security: Does not store URL with token in variables that might be logged.
 * Error objects are sanitized to prevent token exposure.
 *
 * @param {string} message - Message text (supports Markdown)
 * @param {string} type - Notification type: 'info', 'warning', 'error'
 * @returns {Promise<boolean>} - True if sent successfully
 */
export async function sendTelegramNotification(message, type = "info") {
  if (!config.telegram.enabled) {
    logger.debug("Telegram notifications disabled, skipping...");
    return false;
  }

  if (!config.telegram.botToken || !config.telegram.chatId) {
    logger.warn("Telegram bot token or chat ID not configured");
    return false;
  }

  const emoji = {
    info: "ℹ️",
    warning: "⚠️",
    error: "🚨",
    success: "✅",
  };

  const prefix = emoji[type] || emoji.info;
  const fullMessage = `${prefix} *WhatsApp Scheduler*\\n\\n${message}`;

  try {
    // Don't store URL in variable that might be logged
    const response = await fetch(
      `https://api.telegram.org/bot${config.telegram.botToken}/sendMessage`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        // An alert that never returns must not hold up whatever raised it.
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          chat_id: config.telegram.chatId,
          text: fullMessage,
          parse_mode: "Markdown",
          disable_web_page_preview: true,
        }),
      },
    );

    const result = await response.json();

    if (!result.ok) {
      // Don't log the full result object which might contain sensitive data
      logger.error(
        { description: result.description, errorCode: result.error_code },
        "Telegram API error",
      );
      return false;
    }

    logger.info({ type }, "Telegram notification sent");
    return true;
  } catch (error) {
    // Don't log error.config or error.request which might contain token
    logger.error(
      { message: error.message, name: error.name },
      "Failed to send Telegram notification",
    );
    return false;
  }
}

/**
 * Send session logged out notification
 */
export async function notifySessionLoggedOut() {
  return sendTelegramNotification(
    `🚫 *Session Logged Out*
    
    The WhatsApp session has been disconnected.
    
    Please reconnect from the admin panel.`,
    "error",
  );
}

/**
 * Send connection failure notification
 * @param {string} errorMessage - Error details
 * @param {number} attempts - Number of attempts made
 */
export async function notifyConnectionFailure(errorMessage, attempts) {
  return sendTelegramNotification(
    `❌ *Connection Failed*
    
    Attempts: ${attempts}
    
    Error: ${errorMessage}
    
    Please check the admin panel.`,
    "error",
  );
}

/**
 * Send connection restored notification
 */
export async function notifyConnectionRestored() {
  return sendTelegramNotification(
    `✅ *Connection Restored*
    
    WhatsApp connection has been restored successfully.`,
    "success",
  );
}

/**
 * Send critical error notification
 * @param {string} errorMessage - Error details
 */
export async function notifyCriticalError(errorMessage) {
  return sendTelegramNotification(
    `🔴 *Critical Error*
    
    ${errorMessage}
    
    Immediate attention required.`,
    "error",
  );
}

export default {
  sendTelegramNotification,
  notifySessionLoggedOut,
  notifyConnectionFailure,
  notifyConnectionRestored,
  notifyCriticalError,
};
