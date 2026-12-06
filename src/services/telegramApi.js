/**
 * Telegram Bot API client.
 *
 * Every request goes through `callApi`, which is the only place the bot token
 * is interpolated into a URL. The token is never put in a variable that gets
 * logged, never included in a thrown error, and never returned to a caller —
 * a leaked bot token is full control of the bot.
 */

import fs from "node:fs";
import path from "node:path";
import { createLogger } from "../lib/logger.js";
import { decryptBotToken } from "../lib/telegramBotTokenCrypto.js";
import { getTelegramAccount } from "../models/TelegramAccount.js";

const logger = createLogger("telegram-api");

const API_BASE = "https://api.telegram.org";
const REQUEST_TIMEOUT_MS = 20_000;
const METHOD_NAME = /^[A-Za-z][A-Za-z0-9]{0,64}$/;
const BOT_TOKEN = /^\d+:[A-Za-z0-9_-]+$/;

/**
 * An error carrying Telegram's own description, safe to show to an operator.
 */
export class TelegramApiError extends Error {
  /**
   * @param {string} message
   * @param {{code?: number, method?: string, retryAfter?: number}} [details]
   */
  constructor(message, { code, method, retryAfter } = {}) {
    super(message);
    this.name = "TelegramApiError";
    this.code = code;
    this.method = method;
    this.retryAfter = retryAfter;
  }
}

/**
 * `1234:AA...xyz` → `1234:AA…xyz`, safe to display.
 *
 * @param {string} token
 * @returns {string}
 */
export function tokenHintOf(token) {
  const value = String(token || "");
  if (value.length < 12) return "••••";
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

/**
 * Call a Bot API method.
 *
 * @param {string} token bot token
 * @param {string} method e.g. "getMe"
 * @param {object} [params] JSON body
 * @param {{timeoutMs?: number}} [options]
 * @returns {Promise<any>} the `result` field of a successful response
 * @throws {TelegramApiError} on a network failure or an `ok: false` response
 */
export async function callApi(token, method, params = {}, options = {}) {
  if (typeof token !== "string" || !BOT_TOKEN.test(token)) {
    throw new TelegramApiError("Telegram bot token is not configured");
  }
  if (!METHOD_NAME.test(method)) {
    throw new TelegramApiError("Unknown Telegram method", { method });
  }
  const url = new URL(`/bot${token}/${method}`, API_BASE);
  if (url.origin !== API_BASE) {
    throw new TelegramApiError("Refusing a non-Telegram URL");
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? REQUEST_TIMEOUT_MS,
  );

  try {
    // The URL is built inline so no variable ever holds the token.
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal: controller.signal,
    });

    const payload = await response.json().catch(() => null);
    if (!payload?.ok) {
      const retryAfter = payload?.parameters?.retry_after;
      throw new TelegramApiError(
        payload?.description || `Telegram ${method} failed`,
        { code: payload?.error_code ?? response.status, method, retryAfter },
      );
    }
    return payload.result;
  } catch (error) {
    if (error instanceof TelegramApiError) throw error;
    if (error?.name === "AbortError") {
      throw new TelegramApiError(`Telegram ${method} timed out`, { method });
    }
    // error.message from fetch can contain the request URL — and therefore the
    // token — so only the error's name is reported.
    throw new TelegramApiError(`Telegram ${method} failed (${error?.name})`, {
      method,
    });
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Upload a local file alongside form fields (sendPhoto, sendDocument, …).
 *
 * @param {string} token
 * @param {string} method
 * @param {string} field the multipart field name, e.g. "photo"
 * @param {string} filePath
 * @param {Record<string, string|number>} [fields]
 * @returns {Promise<any>}
 */
export async function callApiWithFile(
  token,
  method,
  field,
  filePath,
  fields = {},
) {
  if (typeof token !== "string" || !BOT_TOKEN.test(token)) {
    throw new TelegramApiError("Telegram bot token is not configured");
  }
  if (!METHOD_NAME.test(method)) {
    throw new TelegramApiError("Unknown Telegram method", { method });
  }
  const url = new URL(`/bot${token}/${method}`, API_BASE);
  if (url.origin !== API_BASE) {
    throw new TelegramApiError("Refusing a non-Telegram URL");
  }

  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) form.append(key, String(value));
  }
  const buffer = await fs.promises.readFile(filePath);
  form.append(field, new Blob([buffer]), path.basename(filePath));

  const controller = new AbortController();
  // Uploads get a longer budget than JSON calls — a video can be large.
  const timeout = setTimeout(() => controller.abort(), 120_000);

  try {
    const response = await fetch(url, {
      method: "POST",
      body: form,
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null);
    if (!payload?.ok) {
      throw new TelegramApiError(
        payload?.description || `Telegram ${method} failed`,
        {
          code: payload?.error_code ?? response.status,
          method,
          retryAfter: payload?.parameters?.retry_after,
        },
      );
    }
    return payload.result;
  } catch (error) {
    if (error instanceof TelegramApiError) throw error;
    if (error?.name === "AbortError") {
      throw new TelegramApiError(`Telegram ${method} timed out`, { method });
    }
    throw new TelegramApiError(`Telegram ${method} failed (${error?.name})`, {
      method,
    });
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * The configured bot token, or `null` when Telegram is not set up.
 *
 * The stored value is AES-256-GCM ciphertext (see
 * src/lib/telegramBotTokenCrypto.js); it is decrypted here, the one place a
 * plaintext token is produced for a send. A ciphertext that cannot be
 * decrypted — the encryption secret changed since the token was stored —
 * throws rather than looking like "not configured".
 *
 * @returns {Promise<string|null>}
 */
export async function getActiveToken() {
  const account = await getTelegramAccount();
  if (!account?.isActive || !account?.botToken) return null;
  try {
    return decryptBotToken(account.botToken);
  } catch {
    throw new TelegramApiError(
      "The stored Telegram bot token could not be decrypted. " +
        "The encryption secret may have changed since the bot was connected; " +
        "reconnect the bot to store a new token.",
    );
  }
}

/**
 * Verify a token and return the bot's identity.
 *
 * @param {string} token
 * @returns {Promise<{id: number, username: string, name: string}>}
 */
export async function verifyToken(token) {
  const me = await callApi(token, "getMe");
  logger.info({ botUsername: me.username }, "Telegram bot verified");
  return {
    id: me.id,
    username: me.username,
    name:
      [me.first_name, me.last_name].filter(Boolean).join(" ") || me.username,
  };
}

/**
 * Look up a chat by numeric id or `@username`.
 *
 * @param {string} token
 * @param {string|number} chatId
 * @returns {Promise<object>} the raw Telegram chat object
 */
export async function getChat(token, chatId) {
  return callApi(token, "getChat", { chat_id: chatId });
}

/**
 * @param {string} token
 * @param {string|number} chatId
 * @returns {Promise<number>} member count, or 0 when Telegram declines
 */
export async function getChatMemberCount(token, chatId) {
  try {
    return await callApi(token, "getChatMemberCount", { chat_id: chatId });
  } catch {
    // Not permitted for every chat type; a missing count is not an error.
    return 0;
  }
}

/**
 * Fetch pending updates.
 *
 * `getUpdates` is the only way a bot learns which chats it is in, and it is
 * destructive: acknowledging an update with a higher offset drops it for good.
 * The caller persists the returned offset for that reason.
 *
 * @param {string} token
 * @param {{offset?: number, limit?: number}} [options]
 * @returns {Promise<object[]>}
 */
export async function getUpdates(token, { offset = 0, limit = 100 } = {}) {
  return callApi(
    token,
    "getUpdates",
    {
      offset,
      limit,
      timeout: 0,
      allowed_updates: ["message", "channel_post", "my_chat_member"],
    },
    { timeoutMs: 30_000 },
  );
}

/** A chat photo above this size is skipped rather than cached in MongoDB. */
const PROFILE_IMAGE_MAX_BYTES = 512 * 1024;

/**
 * The chat photo and header metadata a bot can see.
 *
 * Two round trips, which is why the caller caches the result: `getChat`
 * returns a `ChatPhoto` holding only file *ids*, and a file id has to be
 * exchanged for a path through `getFile` before the CDN will serve it.
 *
 * Note what is deliberately absent: presence. The Bot API exposes no online
 * status or last-seen for any chat — see lib/presence.js — so this returns
 * none and the preview shows no second line for a private chat.
 *
 * @param {string} token
 * @param {string|number} chatId
 * @returns {Promise<{kind: string, name: string|null, username: string|null,
 *   memberCount: number|null, image: string|null, imageId: string|null}>}
 */
export async function fetchChatProfile(token, chatId) {
  const chat = await getChat(token, chatId);

  const kind =
    chat.type === "private"
      ? "person"
      : chat.type === "channel"
        ? "channel"
        : "group";

  const name =
    chat.title ||
    [chat.first_name, chat.last_name].filter(Boolean).join(" ") ||
    (chat.username ? `@${chat.username}` : null);

  // Only groups and channels have a count worth showing; a private chat's is
  // always two and Telegram does not render it.
  const memberCount =
    kind === "person" ? null : await getChatMemberCount(token, chatId);

  // `small_file_id` is the 160px variant — the header renders it at 36px, so
  // the big one would be bytes spent on nothing.
  const fileId = chat.photo?.small_file_id ?? null;
  const image = fileId ? await downloadFile(token, fileId) : null;

  return {
    kind,
    name,
    username: chat.username ? String(chat.username) : null,
    memberCount: memberCount || null,
    image,
    // `small_file_unique_id` is stable per photo and changes when the chat
    // photo does, which is exactly what a cache-buster needs.
    imageId: chat.photo?.small_file_unique_id ?? null,
  };
}

/**
 * Resolve a file id and download it as a base64 data URI.
 *
 * @param {string} token
 * @param {string} fileId
 * @returns {Promise<string|null>} null whenever the file cannot be had, since
 *   a missing avatar is a fallback letter, never an error
 */
async function downloadFile(token, fileId) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const file = await callApi(token, "getFile", { file_id: fileId });
    const filePath = file?.file_path;
    if (typeof filePath !== "string") return null;
    if (Number(file.file_size) > PROFILE_IMAGE_MAX_BYTES) return null;
    if (
      filePath.length > 512 ||
      filePath.startsWith("/") ||
      filePath.includes("..") ||
      filePath.includes("\\") ||
      filePath.includes("://") ||
      !/^[A-Za-z0-9._/-]+$/.test(filePath)
    ) {
      return null;
    }

    // The file endpoint is /file/bot<token>/<path>, a different prefix from
    // the method endpoint. The origin check is what keeps a file_path from
    // choosing a different host. Built inline so no variable holds the token.
    const url = new URL(`/file/bot${token}/${filePath}`, API_BASE);
    if (url.origin !== API_BASE) return null;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;

    const contentType =
      response.headers.get("content-type")?.split(";", 1)[0]?.toLowerCase() ||
      "image/jpeg";
    if (!contentType.startsWith("image/") || contentType === "image/svg+xml") {
      return null;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0 || buffer.length > PROFILE_IMAGE_MAX_BYTES) {
      return null;
    }
    return `data:${contentType};base64,${buffer.toString("base64")}`;
  } catch (error) {
    // Never the token: a fetch error's message can carry the request URL.
    logger.warn(
      { name: error?.name },
      "Could not download a Telegram chat photo",
    );
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export default {
  callApi,
  callApiWithFile,
  getActiveToken,
  verifyToken,
  getChat,
  getChatMemberCount,
  getUpdates,
  fetchChatProfile,
  tokenHintOf,
  TelegramApiError,
};
