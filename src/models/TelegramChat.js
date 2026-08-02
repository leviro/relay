/**
 * TelegramChat Model
 *
 * A chat the bot can post to.
 *
 * Worth being explicit about a Bot API limitation: **a bot cannot list the
 * chats it belongs to.** There is no `getChats` method. A chat becomes known
 * one of two ways:
 *
 *   1. Discovery — someone messages the bot, or the bot is added to a group or
 *      channel, and the resulting update is read via `getUpdates`.
 *   2. Manual — an operator supplies a numeric chat id or `@channelusername`,
 *      which is then verified with `getChat`.
 *
 * Both paths land here, distinguished by `source`.
 */

import mongoose from "mongoose";
import { withUniformTimestamps } from "./timestamps.js";

const { Schema, model } = mongoose;

const TelegramChatSchema = new Schema(
  {
    // Telegram chat ids are signed 64-bit; groups and channels are negative.
    chatId: { type: String, required: true, unique: true },
    type: {
      type: String,
      enum: ["private", "group", "supergroup", "channel"],
      required: true,
    },
    title: { type: String },
    username: { type: String },
    firstName: { type: String },
    lastName: { type: String },
    description: { type: String },
    memberCount: { type: Number, default: 0 },

    // Whether the last verification found the bot able to post here.
    canPost: { type: Boolean, default: true },
    // Why we know about this chat.
    source: {
      type: String,
      enum: ["discovered", "manual"],
      default: "discovered",
    },
    isActive: { type: Boolean, default: true },
    lastMessageAt: { type: Date },
    lastVerifiedAt: { type: Date },
  },
  { timestamps: true },
);

withUniformTimestamps(TelegramChatSchema);

// The picker lists postable chats alphabetically.
TelegramChatSchema.index({ isActive: 1, title: 1 });
TelegramChatSchema.index({ type: 1 });

/**
 * A human label for a chat, whatever fields Telegram happened to supply.
 *
 * @param {object} chat
 * @returns {string}
 */
export function telegramChatLabel(chat) {
  if (chat?.title) return chat.title;
  const name = [chat?.firstName, chat?.lastName].filter(Boolean).join(" ");
  if (name) return name;
  if (chat?.username) return `@${chat.username}`;
  return String(chat?.chatId ?? "Unknown chat");
}

export const TelegramChat = model("TelegramChat", TelegramChatSchema);
