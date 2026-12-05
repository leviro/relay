/**
 * Pure Telegram error classification and `retry_after` extraction.
 *
 * Kept free of BullMQ queues and Mongoose models so workers and unit tests can
 * import backoff/retry helpers without opening any Redis connections.
 */

import { UnrecoverableError } from "bullmq";
import { TelegramApiError } from "../services/telegramApi.js";

/**
 * Wrap permanent Telegram 4xx rejections (400 bad request, 401 bad token,
 * 403 bot blocked/kicked, 404 chat not found) in `UnrecoverableError` so
 * BullMQ stops retrying immediately. 429 FloodWait and 5xx stay retryable.
 *
 * @param {unknown} error
 * @returns {unknown}
 */
export function classifyTelegramError(error) {
  if (
    error instanceof TelegramApiError &&
    typeof error.code === "number" &&
    error.code >= 400 &&
    error.code < 500 &&
    error.code !== 408 &&
    error.code !== 429
  ) {
    return new UnrecoverableError(error.message, { cause: error });
  }
  return error;
}

/**
 * How long BullMQ should wait before retrying, honouring Telegram's own
 * `retry_after` when it rate-limits us.
 *
 * @param {unknown} error
 * @returns {number|null} milliseconds, or null to use the default backoff
 */
export function retryDelayFor(error) {
  if (error instanceof TelegramApiError && error.retryAfter) {
    return error.retryAfter * 1000;
  }
  return null;
}

export default { classifyTelegramError, retryDelayFor };
