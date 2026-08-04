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
  if (waJid) filter.waJid = waJid;
  if (telegramChatId) filter.telegramChatId = String(telegramChatId);
  if (enabledOnly) filter.enabled = true;

  const docs = await ChannelLink.find(filter, CHANNEL_LINK_PROJECTION)
    .sort({ createdAt: -1 })
    .lean();
  return toChannelLinkDtoList(docs);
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
  direction = "wa_to_tg",
  note = "",
  enabled = true,
  createdBy = "admin",
}) {
  const normalizedJid = normalizeJid(waJid);
  if (!normalizedJid) throw new Error("A valid WhatsApp target is required");
  if (!telegramChatId) throw new Error("A Telegram chat is required");

  const doc = await ChannelLink.findOneAndUpdate(
    { waJid: normalizedJid, telegramChatId: String(telegramChatId) },
    {
      $set: { waLabel, telegramLabel, direction, note, enabled },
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
