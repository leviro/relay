/**
 * Telegram DTOs.
 *
 * The bot token never appears in any of these — not in the projection, not in
 * the mapper. The account DTO reports the bot's identity and a masked hint so
 * an operator can confirm *which* token is configured without the value.
 */

import {
  isMatchedShape,
  linkShape,
  telegramChatKind,
  waChatKind,
} from "../lib/chatKind.js";
import { idOf, iso, mapList, num, projection } from "./common.js";

export const TELEGRAM_ACCOUNT_FIELDS = [
  "tokenHint",
  "botId",
  "botUsername",
  "botName",
  "isActive",
  "lastVerifiedAt",
  "lastSyncAt",
  "createdAt",
  "updatedAt",
];

export const TELEGRAM_ACCOUNT_PROJECTION = projection(TELEGRAM_ACCOUNT_FIELDS);

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toTelegramAccountDto(doc) {
  if (!doc) return null;
  return {
    configured: Boolean(doc.botToken || doc.tokenHint),
    isActive: Boolean(doc.isActive),
    // Masked, e.g. "123456…wxyz" — enough to identify, useless to an attacker.
    tokenHint: doc.tokenHint ?? null,
    botId: doc.botId ?? null,
    botUsername: doc.botUsername ?? null,
    botName: doc.botName ?? null,
    botLink: doc.botUsername ? `https://t.me/${doc.botUsername}` : null,
    lastVerifiedAt: iso(doc.lastVerifiedAt),
    lastSyncAt: iso(doc.lastSyncAt),
  };
}

export const TELEGRAM_CHAT_FIELDS = [
  "chatId",
  "type",
  "title",
  "username",
  "firstName",
  "lastName",
  "description",
  "memberCount",
  "canPost",
  "source",
  "isActive",
  "lastMessageAt",
  "lastVerifiedAt",
  "createdAt",
  "updatedAt",
];

export const TELEGRAM_CHAT_PROJECTION = projection(TELEGRAM_CHAT_FIELDS);

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toTelegramChatDto(doc) {
  if (!doc) return null;
  const label =
    doc.title ||
    [doc.firstName, doc.lastName].filter(Boolean).join(" ") ||
    (doc.username ? `@${doc.username}` : String(doc.chatId ?? ""));
  return {
    id: idOf(doc),
    chatId: String(doc.chatId ?? ""),
    type: doc.type ?? "private",
    label,
    title: doc.title ?? null,
    username: doc.username ?? null,
    description: doc.description ?? null,
    memberCount: num(doc.memberCount),
    canPost: doc.canPost !== false,
    source: doc.source ?? "discovered",
    isActive: doc.isActive !== false,
    lastMessageAt: iso(doc.lastMessageAt),
    lastVerifiedAt: iso(doc.lastVerifiedAt),
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const CHANNEL_LINK_FIELDS = [
  "waJid",
  "waLabel",
  "telegramChatId",
  "telegramLabel",
  "telegramType",
  "direction",
  "enabled",
  "note",
  "mirroredCount",
  "lastMirroredAt",
  "createdBy",
  "createdAt",
  "updatedAt",
];

export const CHANNEL_LINK_PROJECTION = projection(CHANNEL_LINK_FIELDS);

const DIRECTION_LABELS = {
  wa_to_tg: "WhatsApp → Telegram",
  tg_to_wa: "Telegram → WhatsApp",
  both: "Two-way",
};

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toChannelLinkDto(doc) {
  if (!doc) return null;
  const direction = doc.direction ?? "wa_to_tg";
  // Both sides classified into one vocabulary, so the links page can filter by
  // shape ("group ↔ group") without knowing either platform's conventions.
  const waKind = waChatKind(doc.waJid);
  const telegramKind = telegramChatKind(doc.telegramType);
  return {
    id: idOf(doc),
    waJid: doc.waJid ?? null,
    waLabel: doc.waLabel || doc.waJid || null,
    waKind,
    // The identifier a human can use. A person's JID local part *is* their
    // phone number; a group's or channel's is an internal id that means
    // nothing outside the protocol, so those yield null and the UI shows the
    // label alone.
    waPhone:
      waKind === "person" && String(doc.waJid ?? "").endsWith("@s.whatsapp.net")
        ? `+${String(doc.waJid).split("@")[0]}`
        : null,
    telegramChatId: String(doc.telegramChatId ?? ""),
    telegramLabel: doc.telegramLabel || String(doc.telegramChatId ?? ""),
    telegramKind,
    // Attached from the directory by listLinks(); null for a chat the bot has
    // never seen or one that simply has no public @username.
    telegramUsername: doc.telegramUsername
      ? `@${String(doc.telegramUsername).replace(/^@/, "")}`
      : null,
    shape: linkShape(waKind, telegramKind),
    matchedShape: isMatchedShape(waKind, telegramKind),
    direction,
    directionLabel: DIRECTION_LABELS[direction] ?? direction,
    mirrorsToTelegram: direction === "wa_to_tg" || direction === "both",
    mirrorsToWhatsApp: direction === "tg_to_wa" || direction === "both",
    enabled: doc.enabled !== false,
    note: doc.note ?? "",
    mirroredCount: num(doc.mirroredCount),
    lastMirroredAt: iso(doc.lastMirroredAt),
    createdBy: doc.createdBy ?? null,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const TELEGRAM_MESSAGE_FIELDS = [
  "jobId",
  "chatId",
  "chatLabel",
  "identity",
  "type",
  "text",
  "caption",
  "mediaPath",
  // The normalized poll/buttons payload. Needed because the edit dialog
  // reopens the builder on what was actually queued — without it the builder
  // opens blank and refuses to save a message nobody meant to change.
  "interactive",
  "galleryItemIds",
  "scheduleAt",
  "status",
  "attempts",
  "maxAttempts",
  "lastError",
  "processedAt",
  "telegramMessageId",
  "source",
  "mirroredFromJid",
  "createdAt",
  "updatedAt",
];

export const TELEGRAM_MESSAGE_PROJECTION = projection(TELEGRAM_MESSAGE_FIELDS);

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toTelegramMessageDto(doc) {
  if (!doc) return null;
  return {
    id: idOf(doc),
    jobId: doc.jobId ?? null,
    chatId: String(doc.chatId ?? ""),
    chatLabel: doc.chatLabel || String(doc.chatId ?? ""),
    identity: doc.identity === "personal" ? "personal" : "bot",
    type: doc.type ?? "text",
    text: doc.text ?? null,
    caption: doc.caption ?? null,
    hasMedia: Boolean(doc.mediaPath),
    scheduleAt: iso(doc.scheduleAt),
    status: doc.status ?? "pending",
    attempts: num(doc.attempts),
    maxAttempts: num(doc.maxAttempts, 5),
    lastError: doc.lastError ?? null,
    processedAt: iso(doc.processedAt),
    telegramMessageId: doc.telegramMessageId ?? null,
    source: doc.source ?? "dashboard",
    // Present when this send exists because a WhatsApp message was mirrored.
    mirroredFromJid: doc.mirroredFromJid ?? null,
    isMirrored: Boolean(doc.mirroredFromJid),
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const TELEGRAM_USER_CHAT_FIELDS = [
  "chatId",
  "type",
  "title",
  "username",
  "isBot",
  "unreadCount",
  "lastSyncAt",
];

export const TELEGRAM_USER_CHAT_PROJECTION = projection(
  TELEGRAM_USER_CHAT_FIELDS,
);

/**
 * A dialog of the connected Telegram *personal account*. Never includes
 * `inputPeer` — that's an internal addressing detail for the MTProto client,
 * not something the UI needs.
 *
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toTelegramUserChatDto(doc) {
  if (!doc) return null;
  const label =
    doc.title || (doc.username ? `@${doc.username}` : String(doc.chatId ?? ""));
  return {
    chatId: String(doc.chatId ?? ""),
    type: doc.type,
    title: doc.title ?? null,
    username: doc.username ?? null,
    isBot: Boolean(doc.isBot),
    label,
    unreadCount: num(doc.unreadCount),
    lastSyncAt: iso(doc.lastSyncAt),
  };
}

export const toTelegramChatDtoList = (docs) => mapList(docs, toTelegramChatDto);
export const toTelegramUserChatDtoList = (docs) =>
  mapList(docs, toTelegramUserChatDto);
export const toChannelLinkDtoList = (docs) => mapList(docs, toChannelLinkDto);
export const toTelegramMessageDtoList = (docs) =>
  mapList(docs, toTelegramMessageDto);

export default {
  toTelegramAccountDto,
  toTelegramChatDto,
  toTelegramChatDtoList,
  toTelegramUserChatDto,
  toTelegramUserChatDtoList,
  toChannelLinkDto,
  toChannelLinkDtoList,
  toTelegramMessageDto,
  toTelegramMessageDtoList,
};
