/**
 * TelegramUserChat Model
 *
 * The real dialog list (chats, groups, channels) of the connected Telegram
 * personal account — as opposed to TelegramChat.js, which is the bot's
 * directory built from getUpdates. This one comes straight from
 * `client.getDialogs()`, so it's a true "your last chats" list.
 *
 * `inputPeer` is stored because MTProto needs more than a bare id to address
 * a chat — channels and users require an `access_hash` too, and the
 * TelegramClient's in-memory entity cache does not survive a worker restart.
 * It is the plain fields of the `Api.TypeInputPeer` gramjs/teleproto returns
 * (className plus whichever of userId/channelId/chatId + accessHash apply),
 * serializable as-is and reconstructed with `new Api[inputPeer.className]()`
 * at send time (see telegramUserClient.js).
 */

import mongoose from "mongoose";
import { withUniformTimestamps } from "./timestamps.js";

const { Schema, model } = mongoose;

const TelegramUserChatSchema = new Schema(
  {
    chatId: { type: String, required: true, unique: true },
    type: {
      type: String,
      enum: ["user", "group", "channel"],
      required: true,
    },
    title: { type: String },
    username: { type: String },
    // Only meaningful when type === "user" — MTProto has no separate dialog
    // type for a bot, it's just a user whose entity carries `.bot: true`.
    isBot: { type: Boolean, default: false },
    inputPeer: { type: Schema.Types.Mixed, required: true },
    unreadCount: { type: Number, default: 0 },
    lastSyncAt: { type: Date },
  },
  { timestamps: true },
);

withUniformTimestamps(TelegramUserChatSchema);

TelegramUserChatSchema.index({ title: 1 });
TelegramUserChatSchema.index({ type: 1 });

export const TelegramUserChat = model(
  "TelegramUserChat",
  TelegramUserChatSchema,
);
