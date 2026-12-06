/**
 * Telegram chat directory.
 *
 * The Bot API has no "list my chats" method, so the directory is built two
 * ways and both are exposed in the UI:
 *
 *   - `syncFromUpdates()` drains `getUpdates` and records every chat seen.
 *     A chat appears once someone messages the bot, or once the bot is added
 *     to a group or channel.
 *   - `addChatManually()` takes a numeric id or `@channelusername` and
 *     verifies it with `getChat`.
 */

import {
  TELEGRAM_CHAT_PROJECTION,
  toTelegramChatDto,
  toTelegramChatDtoList,
} from "../dto/index.js";
import { createLogger } from "../lib/logger.js";
import {
  getTelegramAccount,
  updateTelegramAccount,
} from "../models/TelegramAccount.js";
import { TelegramChat, telegramChatLabel } from "../models/TelegramChat.js";
import { getChat, getChatMemberCount, getUpdates } from "./telegramApi.js";

const logger = createLogger("telegram-directory");

/**
 * Map a raw Telegram chat object onto our schema fields.
 *
 * @param {object} chat
 * @returns {object}
 */
function chatFields(chat) {
  return {
    type: chat.type,
    title: chat.title ?? null,
    username: chat.username ?? null,
    firstName: chat.first_name ?? null,
    lastName: chat.last_name ?? null,
    description: chat.description ?? null,
  };
}

/**
 * Drain pending updates and record every chat they mention.
 *
 * @param {string} token
 * @returns {Promise<{discovered: number, updated: number, processed: number}>}
 */
export async function syncFromUpdates(token) {
  const account = await getTelegramAccount();
  const updates = await getUpdates(token, {
    offset: account?.updateOffset || 0,
  });

  const summary = { discovered: 0, updated: 0, processed: updates.length };
  if (updates.length === 0) {
    await updateTelegramAccount({ lastSyncAt: new Date() });
    return summary;
  }

  const operations = [];
  const seen = new Set();
  let highestUpdateId = account?.updateOffset || 0;

  for (const update of updates) {
    highestUpdateId = Math.max(highestUpdateId, update.update_id);
    const chat =
      update.message?.chat ||
      update.channel_post?.chat ||
      update.my_chat_member?.chat;
    if (!chat?.id || seen.has(String(chat.id))) continue;
    seen.add(String(chat.id));

    // A `my_chat_member` update where the bot was removed or banned means the
    // chat is no longer postable.
    const status = update.my_chat_member?.new_chat_member?.status;
    const removed = status === "left" || status === "kicked";

    operations.push({
      updateOne: {
        filter: { chatId: String(chat.id) },
        update: {
          $set: {
            ...chatFields(chat),
            canPost: !removed,
            isActive: !removed,
            lastMessageAt: new Date(),
          },
          $setOnInsert: { chatId: String(chat.id), source: "discovered" },
        },
        upsert: true,
      },
    });
  }

  if (operations.length > 0) {
    const result = await TelegramChat.bulkWrite(operations, { ordered: false });
    summary.discovered = result.upsertedCount ?? 0;
    summary.updated = result.modifiedCount ?? 0;
  }

  // Acknowledge the batch. Telegram drops anything at or below this offset, so
  // it is only advanced after the chats have been written.
  await updateTelegramAccount({
    updateOffset: highestUpdateId + 1,
    lastSyncAt: new Date(),
  });

  logger.info(summary, "Telegram chats synchronized from updates");
  return summary;
}

/**
 * Add a chat by numeric id or `@username`, verifying it exists first.
 *
 * @param {string} token
 * @param {string} identifier
 * @returns {Promise<object>} the chat DTO
 * @throws when Telegram cannot resolve the identifier
 */
export async function addChatManually(token, identifier) {
  const target = String(identifier || "").trim();
  if (!target) throw new Error("A chat id or @username is required");

  const chat = await getChat(token, target);
  const memberCount = await getChatMemberCount(token, chat.id);

  const doc = await TelegramChat.findOneAndUpdate(
    { chatId: String(chat.id) },
    {
      $set: {
        ...chatFields(chat),
        memberCount,
        canPost: true,
        isActive: true,
        lastVerifiedAt: new Date(),
      },
      $setOnInsert: { chatId: String(chat.id), source: "manual" },
    },
    { upsert: true, returnDocument: "after", lean: true },
  );

  logger.info({ chatId: String(chat.id) }, "Telegram chat added manually");
  return toTelegramChatDto(doc);
}

/**
 * @param {{search?: string, type?: string, activeOnly?: boolean}} [options]
 * @returns {Promise<object[]>}
 */
export async function listChats({ search, type, activeOnly = false } = {}) {
  const filter = {};
  if (activeOnly) filter.isActive = true;
  if (typeof type === "string" && type && type !== "all") filter.type = type;
  if (typeof search === "string" && search) {
    const term = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { title: { $regex: term, $options: "i" } },
      { username: { $regex: term, $options: "i" } },
      { firstName: { $regex: term, $options: "i" } },
      { chatId: { $regex: term, $options: "i" } },
    ];
  }

  const docs = await TelegramChat.find(filter, TELEGRAM_CHAT_PROJECTION)
    .sort({ title: 1, firstName: 1 })
    .lean();
  return toTelegramChatDtoList(docs);
}

/**
 * @param {string} chatId
 * @returns {Promise<object|null>}
 */
export async function getChatRecord(chatId) {
  return TelegramChat.findOne({ chatId: String(chatId) }).lean();
}

/**
 * Display label for a chat id, falling back to the id itself.
 *
 * The bot's directory and the personal account's dialog list are separate
 * collections holding disjoint chats, so a personal-account send has to be
 * looked up in the second one — otherwise every message it queues is labelled
 * with a bare numeric id.
 *
 * @param {string} chatId
 * @param {"bot"|"personal"} [identity]
 * @returns {Promise<string>}
 */
export async function labelForChat(chatId, identity = "bot") {
  if (identity === "personal") {
    const { TelegramUserChat } = await import("../models/TelegramUserChat.js");
    const dialog = await TelegramUserChat.findOne({
      chatId: String(chatId),
    }).lean();
    if (dialog) return dialog.title || dialog.username || String(chatId);
  }
  const record = await getChatRecord(chatId);
  return record ? telegramChatLabel(record) : String(chatId);
}

/**
 * @param {string} chatId
 * @returns {Promise<boolean>} whether a chat was removed
 */
export async function removeChat(chatId) {
  const result = await TelegramChat.deleteOne({ chatId: String(chatId) });
  return result.deletedCount > 0;
}

export default {
  syncFromUpdates,
  addChatManually,
  listChats,
  getChatRecord,
  labelForChat,
  removeChat,
};
