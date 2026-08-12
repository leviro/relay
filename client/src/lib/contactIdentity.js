/**
 * How the Contacts page reads a contact and a channel.
 *
 * Both shapes arrive in two spellings — `phone_number` beside `phoneNumber`,
 * `subscriber_count` beside `subscriberCount` — because the DTO layer was
 * introduced after the pages were written and the older responses are still
 * what some endpoints return. Every reader used to pick one and get `undefined`
 * from the other, so the accessors live here and the page never touches a
 * field name directly.
 */

/** @param {{id: string}} contact */
export const contactId = (contact) => contact.id;

/** @param {{phone_number?: string, phoneNumber?: string}} contact */
export const contactPhone = (contact) =>
  contact.phone_number || contact.phoneNumber || "";

/**
 * One spelling per field, and an avatar URL rather than an inlined image.
 *
 * The API sends a URL to the cached avatar route (`/api/media/channel/...`)
 * instead of base64, so the channel list payload stays small and each picture
 * is cached by the browser on its own.
 *
 * @param {object[]} channels
 * @returns {object[]}
 */
export function normalizeChannels(channels) {
  return channels.map((channel) => ({
    ...channel,
    subscriberCount: channel.subscriberCount ?? channel.subscriber_count ?? 0,
    isVerified: channel.isVerified ?? channel.is_verified ?? false,
    inviteCode: channel.inviteCode ?? channel.invite_code ?? null,
    isMuted: channel.isMuted ?? channel.is_muted ?? false,
    createdAt: channel.createdAt ?? channel.created_at ?? null,
    avatarUrl: channel.avatarUrl ?? channel.image ?? null,
  }));
}

export default { contactId, contactPhone, normalizeChannels };
