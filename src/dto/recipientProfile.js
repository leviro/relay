/**
 * Recipient profile DTO.
 *
 * `image` is the field this exists to keep out: a 10–30 KB base64 data URI
 * that would otherwise ride along with every preview response. The client gets
 * a URL instead, and loads it once through the cached media route.
 *
 * `lastError` stays server-side too. The operator does not need "Bad Request:
 * chat not found" under a contact name — the header simply falls back to the
 * letter avatar, which is what WhatsApp and Telegram themselves show.
 */

import { iso } from "./common.js";

/**
 * @param {object|null} profile a row from services/recipientProfile.js
 * @returns {object|null}
 */
export function toRecipientProfileDto(profile) {
  if (!profile) return null;

  return {
    platform: profile.platform,
    peerId: profile.peerId,
    kind: profile.kind || "unknown",
    name: profile.name || null,
    username: profile.username || null,
    memberCount: profile.memberCount || null,
    // Only present once something has actually been cached, so the client can
    // tell "no picture" from "not fetched yet" and avoid a 404 round trip.
    // `?v=` busts the browser cache when the photo changes.
    avatarUrl: profile.imageId
      ? `/api/media/profile/${encodeURIComponent(profile.platform)}/${encodeURIComponent(profile.peerId)}/avatar?v=${encodeURIComponent(profile.imageId)}`
      : null,
    presence: profile.presence || null,
    presenceSeenAt: iso(profile.presenceSeenAt),
    // True while the first fetch is still in flight, so the header can show a
    // placeholder rather than flashing a letter avatar it is about to replace.
    pending: Boolean(profile.pending),
  };
}

export default { toRecipientProfileDto };
