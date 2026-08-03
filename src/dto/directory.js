/**
 * WhatsApp directory DTOs — contacts, groups, channels and labels.
 *
 * Channel avatars are stored as base64 data URIs. Serialising them into a list
 * response costs roughly 15–20 KB per channel, so the DTO ships a URL to the
 * cached avatar route instead and the image itself never enters a JSON list.
 */

import { idOf, iso, mapList, num, projection } from "./common.js";

export const WA_CONTACT_FIELDS = [
  "jid",
  "lid",
  "name",
  "phoneNumber",
  "notify",
  "status",
  "isBusiness",
  "updatedAt",
];

export const WA_CONTACT_PROJECTION = projection(WA_CONTACT_FIELDS);

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toWaContactDto(doc) {
  if (!doc) return null;
  return {
    id: idOf(doc),
    jid: doc.jid ?? null,
    lid: doc.lid ?? null,
    name: doc.name ?? null,
    phoneNumber: doc.phoneNumber ?? null,
    phone_number: doc.phoneNumber ?? null,
    notify: doc.notify ?? null,
    status: doc.status ?? null,
    isBusiness: Boolean(doc.isBusiness),
    updatedAt: iso(doc.updatedAt),
  };
}

export const WA_GROUP_FIELDS = [
  "jid",
  "name",
  "subject",
  "description",
  "owner",
  "creationTime",
  "participantsCount",
  "isAnnounce",
  "isRestrict",
  "userIsAdmin",
  "canSend",
  "updatedAt",
];

export const WA_GROUP_PROJECTION = projection(WA_GROUP_FIELDS);

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toWaGroupDto(doc) {
  if (!doc) return null;
  return {
    id: idOf(doc),
    jid: doc.jid ?? null,
    name: doc.name ?? doc.subject ?? null,
    subject: doc.subject ?? null,
    description: doc.description ?? null,
    owner: doc.owner ?? null,
    // Baileys reports group creation in epoch seconds; `iso()` normalizes it.
    creationTime: iso(doc.creationTime),
    participantsCount: num(doc.participantsCount),
    isAnnounce: Boolean(doc.isAnnounce),
    isRestrict: Boolean(doc.isRestrict),
    userIsAdmin: Boolean(doc.userIsAdmin),
    canSend: doc.canSend !== false,
    updatedAt: iso(doc.updatedAt),
  };
}

/**
 * Note the deliberate absence of `image`: it is replaced by `avatarUrl`.
 */
export const WA_CHANNEL_FIELDS = [
  "jid",
  "name",
  "description",
  "subscriberCount",
  "role",
  "isVerified",
  "inviteCode",
  "imageId",
  "imageUpdatedAt",
  "isMuted",
  "createdAt",
  "updatedAt",
];

export const WA_CHANNEL_PROJECTION = projection(WA_CHANNEL_FIELDS);

/**
 * Build the cache-busting avatar URL for a channel. Returns `null` when the
 * channel has no stored image so the client renders its placeholder instead of
 * firing a request that 404s.
 *
 * @param {object} doc
 * @returns {string|null}
 */
function channelAvatarUrl(doc) {
  if (!doc?.jid) return null;
  // `imageId` is WhatsApp's own picture revision; `hasImage` covers documents
  // synced before imageId existed.
  const hasImage = Boolean(doc.imageId || doc.hasImage || doc.image);
  if (!hasImage) return null;
  const version = doc.imageId || iso(doc.imageUpdatedAt) || "";
  const query = version ? `?v=${encodeURIComponent(version)}` : "";
  return `/api/media/channel/${encodeURIComponent(doc.jid)}/avatar${query}`;
}

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toWaChannelDto(doc) {
  if (!doc) return null;
  const avatarUrl = channelAvatarUrl(doc);
  return {
    id: idOf(doc),
    jid: doc.jid ?? null,
    name: doc.name ?? null,
    description: doc.description ?? null,
    subscriberCount: num(doc.subscriberCount),
    role: doc.role ?? "SUBSCRIBER",
    isVerified: Boolean(doc.isVerified),
    inviteCode: doc.inviteCode ?? null,
    isMuted: Boolean(doc.isMuted),
    avatarUrl,
    // `image` is kept as the same URL so existing consumers keep rendering an
    // avatar; it is a URL now rather than an inlined data URI.
    image: avatarUrl,
    hasAvatar: Boolean(avatarUrl),
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const LABEL_FIELDS = ["waId", "name", "color", "associatedJids"];

export const LABEL_PROJECTION = projection(LABEL_FIELDS);

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toLabelDto(doc) {
  if (!doc) return null;
  return {
    id: idOf(doc),
    waId: doc.waId ?? null,
    name: doc.name ?? null,
    color: num(doc.color),
    associatedJids: doc.associatedJids ?? [],
    chatCount: doc.associatedJids?.length ?? 0,
  };
}

export const toWaContactDtoList = (docs) => mapList(docs, toWaContactDto);
export const toWaGroupDtoList = (docs) => mapList(docs, toWaGroupDto);
export const toWaChannelDtoList = (docs) => mapList(docs, toWaChannelDto);
export const toLabelDtoList = (docs) => mapList(docs, toLabelDto);

export default {
  toWaContactDto,
  toWaContactDtoList,
  toWaGroupDto,
  toWaGroupDtoList,
  toWaChannelDto,
  toWaChannelDtoList,
  toLabelDto,
  toLabelDtoList,
};
