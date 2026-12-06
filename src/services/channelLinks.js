/**
 * WhatsApp ↔ Telegram link rules.
 *
 * Resolution is the hot path: it runs on every send that might mirror, so both
 * lookups are single indexed queries.
 */

import {
  CHANNEL_LINK_PROJECTION,
  toChannelLinkDto,
  toChannelLinkDtoList,
} from "../dto/index.js";
import { normalizeJid } from "../lib/jid.js";
import { createLogger } from "../lib/logger.js";
import { ChannelLink } from "../models/ChannelLink.js";
import { TelegramChat } from "../models/TelegramChat.js";

const logger = createLogger("channel-links");

/**
 * @param {{waJid?: string, telegramChatId?: string, enabledOnly?: boolean}} [filters]
 * @returns {Promise<object[]>}
 */
export async function listLinks({
  waJid,
  telegramChatId,
  enabledOnly = false,
} = {}) {
  const filter = {};
  if (typeof waJid === "string" && waJid) filter.waJid = waJid;
  if (typeof telegramChatId === "string" && telegramChatId) {
    filter.telegramChatId = telegramChatId;
  }
  if (enabledOnly) filter.enabled = true;

  const docs = await ChannelLink.find(filter, CHANNEL_LINK_PROJECTION)
    .sort({ createdAt: -1 })
    .lean();

  // One directory query for the whole page — never one per row. It serves two
  // needs at once: links created before `telegramType` was stored get their
  // type backfilled (and written back, so the next listing does not need it),
  // and every row gets the chat's @username attached, which is the identifier
  // the table shows instead of the raw numeric id.
  await attachDirectoryDetails(docs);

  return toChannelLinkDtoList(docs);
}

/**
 * @param {object[]} docs lean ChannelLink documents, mutated in place
 */
async function attachDirectoryDetails(docs) {
  if (docs.length === 0) return;

  const chats = await TelegramChat.find(
    { chatId: { $in: docs.map((doc) => String(doc.telegramChatId)) } },
    { chatId: 1, type: 1, username: 1 },
  ).lean();
  const byChat = new Map(chats.map((chat) => [String(chat.chatId), chat]));

  const writes = [];
  for (const doc of docs) {
    const chat = byChat.get(String(doc.telegramChatId));
    if (!chat) continue;
    // Attached, never stored: a username can change on Telegram's side, and a
    // stored copy would drift while telling no one.
    doc.telegramUsername = chat.username || null;
    if (!doc.telegramType && chat.type) {
      doc.telegramType = chat.type;
      writes.push({
        updateOne: {
          filter: { _id: doc._id },
          update: { $set: { telegramType: chat.type } },
        },
      });
    }
  }
  if (writes.length > 0) {
    await ChannelLink.bulkWrite(writes).catch((error) => {
      // The rows already render correctly from the in-memory patch above; a
      // failed write just means the next listing re-derives them.
      logger.warn({ err: error }, "Failed to backfill link chat types");
    });
  }
}

/**
 * Create or update the rule for a WhatsApp/Telegram pair.
 *
 * Upserting on the pair is deliberate: two rules for the same pair would
 * mirror every message twice.
 *
 * @param {object} params
 * @param {string} params.waJid
 * @param {string} [params.waLabel]
 * @param {string} params.telegramChatId
 * @param {string} [params.telegramLabel]
 * @param {"wa_to_tg"|"tg_to_wa"|"both"} [params.direction]
 * @param {string} [params.note]
 * @param {boolean} [params.enabled]
 * @param {string} [params.createdBy]
 * @returns {Promise<object>} the link DTO
 */
export async function upsertLink({
  waJid,
  waLabel,
  telegramChatId,
  telegramLabel,
  telegramType,
  direction = "wa_to_tg",
  note = "",
  enabled = true,
  createdBy = "admin",
}) {
  const normalizedJid = normalizeJid(waJid);
  if (!normalizedJid) throw new Error("A valid WhatsApp target is required");
  if (!telegramChatId) throw new Error("A Telegram chat is required");

  // Resolved from the directory when the caller did not supply it, so a link
  // typed by hand still classifies correctly on the links page.
  const resolvedType =
    telegramType ||
    (
      await TelegramChat.findOne(
        { chatId: String(telegramChatId) },
        { type: 1 },
      ).lean()
    )?.type;

  const doc = await ChannelLink.findOneAndUpdate(
    { waJid: normalizedJid, telegramChatId: String(telegramChatId) },
    {
      $set: {
        waLabel,
        telegramLabel,
        direction,
        note,
        enabled,
        ...(resolvedType ? { telegramType: resolvedType } : {}),
      },
      $setOnInsert: {
        waJid: normalizedJid,
        telegramChatId: String(telegramChatId),
        createdBy,
      },
    },
    { upsert: true, returnDocument: "after", lean: true },
  );

  logger.info(
    { waJid: normalizedJid, telegramChatId: String(telegramChatId), direction },
    "Channel link saved",
  );
  return toChannelLinkDto(doc);
}

/**
 * Link several WhatsApp targets to several Telegram chats in one go.
 *
 * The relationship is many-to-many — one WhatsApp group can feed three
 * Telegram channels, and one Telegram channel can collect four WhatsApp
 * groups — so the natural unit of work is a *set* of pairs, not a pair. Doing
 * it one request at a time made the operator repeat the same form for every
 * combination, which is where the cross-product belongs instead.
 *
 * Partial success is reported rather than swallowed: one unresolvable chat
 * should not discard the pairs that were fine, and the caller needs to know
 * which failed.
 *
 * @param {object} params
 * @param {{jid: string, label?: string}[]} params.whatsapp
 * @param {{chatId: string, label?: string, type?: string}[]} params.telegram
 * @param {"wa_to_tg"|"tg_to_wa"|"both"} [params.direction]
 * @param {string} [params.note]
 * @param {boolean} [params.enabled]
 * @param {string} [params.createdBy]
 * @returns {Promise<{links: object[], errors: {pair: string, error: string}[]}>}
 */
export async function upsertLinks({
  whatsapp = [],
  telegram = [],
  direction = "wa_to_tg",
  note = "",
  enabled = true,
  createdBy = "admin",
}) {
  if (whatsapp.length === 0 || telegram.length === 0) {
    throw new Error("Pick at least one target on each side");
  }

  const links = [];
  const errors = [];
  for (const wa of whatsapp) {
    for (const tg of telegram) {
      try {
        links.push(
          await upsertLink({
            waJid: wa.jid,
            waLabel: wa.label,
            telegramChatId: tg.chatId,
            telegramLabel: tg.label,
            telegramType: tg.type,
            direction,
            note,
            enabled,
            createdBy,
          }),
        );
      } catch (error) {
        errors.push({
          pair: `${wa.label || wa.jid} → ${tg.label || tg.chatId}`,
          error: error.message,
        });
      }
    }
  }
  return { links, errors };
}

/**
 * @param {string} id
 * @param {{direction?: string, enabled?: boolean, note?: string}} updates
 * @returns {Promise<object|null>}
 */
export async function updateLink(id, { direction, enabled, note }) {
  const update = {};
  if (direction !== undefined) update.direction = direction;
  if (enabled !== undefined) update.enabled = enabled;
  if (note !== undefined) update.note = note;
  if (Object.keys(update).length === 0) return null;

  const doc = await ChannelLink.findByIdAndUpdate(
    id,
    { $set: update },
    {
      returnDocument: "after",
      lean: true,
      projection: CHANNEL_LINK_PROJECTION,
    },
  );
  return toChannelLinkDto(doc);
}

/**
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export async function deleteLink(id) {
  const result = await ChannelLink.deleteOne({ _id: id });
  return result.deletedCount > 0;
}

/**
 * Telegram chats a WhatsApp send should be mirrored to.
 *
 * @param {string} waJid
 * @returns {Promise<{id: string, telegramChatId: string, telegramLabel: string}[]>}
 */
export async function telegramTargetsFor(waJid) {
  const normalizedJid = normalizeJid(waJid) || waJid;
  const links = await ChannelLink.find(
    {
      waJid: normalizedJid,
      enabled: true,
      direction: { $in: ["wa_to_tg", "both"] },
    },
    { telegramChatId: 1, telegramLabel: 1 },
  ).lean();

  return links.map((link) => ({
    id: String(link._id),
    telegramChatId: link.telegramChatId,
    telegramLabel: link.telegramLabel || link.telegramChatId,
  }));
}

/**
 * WhatsApp targets a Telegram send should be mirrored to.
 *
 * @param {string} telegramChatId
 * @returns {Promise<{id: string, waJid: string, waLabel: string}[]>}
 */
export async function whatsappTargetsFor(telegramChatId) {
  const links = await ChannelLink.find(
    {
      telegramChatId: String(telegramChatId),
      enabled: true,
      direction: { $in: ["tg_to_wa", "both"] },
    },
    { waJid: 1, waLabel: 1 },
  ).lean();

  return links.map((link) => ({
    id: String(link._id),
    waJid: link.waJid,
    waLabel: link.waLabel || link.waJid,
  }));
}

/**
 * Record that a set of links fired, for the "is this rule still working?"
 * column in the UI.
 *
 * @param {string[]} linkIds
 * @returns {Promise<void>}
 */
export async function recordMirror(linkIds) {
  if (!linkIds?.length) return;
  await ChannelLink.updateMany(
    { _id: { $in: linkIds } },
    { $inc: { mirroredCount: 1 }, $set: { lastMirroredAt: new Date() } },
  );
}

export default {
  listLinks,
  upsertLink,
  updateLink,
  deleteLink,
  telegramTargetsFor,
  whatsappTargetsFor,
  recordMirror,
};
