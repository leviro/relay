/**
 * Telegram Notification Module
 *
 * Send notifications to admin via Telegram
 */

import { config } from '../lib/config.js';
import { createLogger } from '../lib/logger.js';

const logger = createLogger('telegram');

/**
 * Send a Telegram notification
 * @param {string} message - Message text (supports Markdown)
 * @param {string} type - Notification type: 'info', 'warning', 'error'
 * @returns {Promise<boolean>} - True if sent successfully
 */
export async function sendTelegramNotification(message, type = 'info') {
  if (!config.telegram.enabled) {
    logger.debug('Telegram notifications disabled, skipping...');
    return false;
  }

  if (!config.telegram.botToken || !config.telegram.chatId) {
    logger.warn('Telegram bot token or chat ID not configured');
    return false;
  }

  const emoji = {
    info: 'ℹ️',
    warning: '⚠️',
    error: '🚨',
    success: '✅',
  };

  const prefix = emoji[type] || emoji.info;
  const fullMessage = `${prefix} *WhatsApp Scheduler*\n\n${message}`;

  try {
    const url = `https://api.telegram.org/bot${config.telegram.botToken}/sendMessage`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        chat_id: config.telegram.chatId,
        text: fullMessage,
        parse_mode: 'Markdown',
        disable_web_page_preview: true,
      }),
    });

    const result = await response.json();

    if (!result.ok) {
      logger.error('Telegram API error:', result);
      return false;
    }

    logger.info(`Telegram notification sent: ${type}`);
    return true;

  } catch (error) {
    logger.error('Failed to send Telegram notification:', error);
    return false;
  }
}

/**
 * Send session logged out notification
 */
export async function notifySessionLoggedOut() {
  return sendTelegramNotification(
    '🚫 *Session Logged Out*\n\n' +
    'The WhatsApp session has been disconnected.\n' +
    'Please reconnect from the admin panel.',
    'error'
  );
}

/**
 * Send connection failure notification
 * @param {string} errorMessage - Error details
 * @param {number} attempts - Number of attempts made
 */
export async function notifyConnectionFailure(errorMessage, attempts) {
  return sendTelegramNotification(
    '❌ *Connection Failed*\n\n' +
    `Attempts: ${attempts}\n` +
    `Error: ${errorMessage}\n\n` +
    'Please check the admin panel.',
    'error'
  );
}

/**
 * Send connection restored notification
 */
export async function notifyConnectionRestored() {
  return sendTelegramNotification(
    '✅ *Connection Restored*\n\n' +
    'WhatsApp connection has been restored successfully.',
    'success'
  );
}

/**
 * Send critical error notification
 * @param {string} errorMessage - Error details
 */
export async function notifyCriticalError(errorMessage) {
  return sendTelegramNotification(
    '🔴 *Critical Error*\n\n' +
    `${errorMessage}\n\n` +
    'Immediate attention required.',
    'error'
  );
}

export default {
  sendTelegramNotification,
  notifySessionLoggedOut,
  notifyConnectionFailure,
  notifyConnectionRestored,
  notifyCriticalError,
};
