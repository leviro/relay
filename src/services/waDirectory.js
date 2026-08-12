/**
 * WhatsApp directory reads.
 *
 * Every query here is projected down to the fields the corresponding DTO
 * actually emits, so MongoDB never ships `__v`, channel avatar blobs, or
 * columns no page renders.
 *
 * They are also **bounded**. These used to return the whole collection, which
 * is what made the compose and campaign pages grow with the size of the
 * account. The pickers do not use them any more — they search through
 * `services/recipientSearch.js`, where the filtering happens next to the index
 * — but a directory read with no ceiling is a shape worth not leaving lying
 * around for the next caller to reach for.
 */

import {
  toWaChannelDtoList,
  toWaContactDtoList,
  toWaGroupDtoList,
  WA_CHANNEL_PROJECTION,
  WA_CONTACT_PROJECTION,
  WA_GROUP_PROJECTION,
} from "../dto/index.js";
import { cachedRasterImage } from "../lib/profileImage.js";
import { WaChannel } from "../models/WaChannel.js";
import { WaContact } from "../models/WaContact.js";
import { WaGroup } from "../models/WaGroup.js";

/**
 * The channel list needs to know whether an avatar exists without loading the
 * base64 payload, so `image` is replaced by a boolean computed in MongoDB.
 */
const CHANNEL_LIST_PROJECTION = {
  ...WA_CHANNEL_PROJECTION,
  hasImage: { $gt: [{ $strLenCP: { $ifNull: ["$image", ""] } }, 0] },
};

/**
 * The most rows one directory read returns. Generous — this is a ceiling on a
 * runaway, not a page size — and `services/recipientSearch.js` is what a
 * picker should use instead of paging through this.
 */
export const DIRECTORY_LIMIT = 1000;

/**
 * @param {{limit?: number}} [options]
 * @returns {Promise<object[]>}
 */
export async function getContacts({ limit = DIRECTORY_LIMIT } = {}) {
  const docs = await WaContact.find({}, WA_CONTACT_PROJECTION)
    .sort({ name: 1 })
    .limit(Math.min(limit, DIRECTORY_LIMIT))
    .lean();
  return toWaContactDtoList(docs);
}

/**
 * @param {{sendableOnly?: boolean}} [options] `sendableOnly` drops the groups
 *   this account cannot post in — an announcement group where it is not an
 *   admin. Offering one is offering a send that WhatsApp will refuse.
 * @returns {Promise<object[]>}
 */
export async function getGroups({
  sendableOnly = false,
  limit = DIRECTORY_LIMIT,
} = {}) {
  const filter = sendableOnly ? { canSend: { $ne: false } } : {};
  const docs = await WaGroup.find(filter, WA_GROUP_PROJECTION)
    .sort({ name: 1 })
    .limit(Math.min(limit, DIRECTORY_LIMIT))
    .lean();
  return toWaGroupDtoList(docs);
}

/**
 * @param {{sendableOnly?: boolean}} [options] `sendableOnly` filters in
 *   MongoDB to the channels the account can post to, instead of fetching every
 *   subscription and discarding most of them in the controller.
 * @returns {Promise<object[]>}
 */
export async function getChannels({
  sendableOnly = false,
  limit = DIRECTORY_LIMIT,
} = {}) {
  const filter = sendableOnly ? { role: { $in: ["ADMIN", "OWNER"] } } : {};
  const docs = await WaChannel.aggregate([
    { $match: filter },
    { $sort: { name: 1 } },
    { $limit: Math.min(limit, DIRECTORY_LIMIT) },
    { $project: CHANNEL_LIST_PROJECTION },
  ]);
  return toWaChannelDtoList(docs);
}

/**
 * The stored avatar for one channel, loaded on its own so the base64 payload
 * stays out of every list query.
 *
 * @param {string} jid
 * @returns {Promise<{image: string, imageId: string|null, updatedAt: Date|null}|null>}
 */
export async function getChannelAvatar(jid) {
  const doc = await WaChannel.findOne(
    { jid },
    { image: 1, imageId: 1, imageUpdatedAt: 1, updatedAt: 1 },
  ).lean();
  const image = cachedRasterImage(doc?.image);
  if (!image) return null;
  return {
    image,
    imageId: doc.imageId ?? null,
    updatedAt: doc.imageUpdatedAt ?? doc.updatedAt ?? null,
  };
}

/**
 * Counts for the dashboard, computed by MongoDB rather than by loading the
 * three collections into memory and reading `.length`.
 *
 * @returns {Promise<{contacts: number, groups: number, channels: number}>}
 */
export async function getDirectoryCounts() {
  const [contacts, groups, channels] = await Promise.all([
    WaContact.estimatedDocumentCount(),
    WaGroup.estimatedDocumentCount(),
    WaChannel.estimatedDocumentCount(),
  ]);
  return { contacts, groups, channels };
}

export default {
  getContacts,
  getGroups,
  getChannels,
  getChannelAvatar,
  getDirectoryCounts,
};
