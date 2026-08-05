/**
 * Recipient profiles for the compose preview.
 *
 * The preview's job is to answer "what will they see?", and half of that
 * answer is the header — the real photo, the real name, and on the one path
 * that can know it, the real presence. This module is the API-side half: it
 * reads the cache, decides whether a refresh is worth a durable command, and
 * hands back a DTO.
 *
 * It never imports a platform client. Baileys, the Bot API's downloader and
 * the MTProto client all live in the worker (see CLAUDE.md), so a refresh goes
 * out as a `FETCH_PROFILE` command and the worker writes the cache row.
 *
 * Staleness is served, not awaited. A cached row is returned immediately and
 * the refresh runs behind it, because a preview that blocks on a WhatsApp
 * round trip while the operator is still typing is worse than one showing a
 * photo from an hour ago.
 */

import { COMMANDS } from "../events/channels.js";
import { waChatKind } from "../lib/chatKind.js";
import { createLogger } from "../lib/logger.js";
import { isPresenceFresh } from "../lib/presence.js";
import {
  PRESENCE_TTL_MS,
  PROFILE_TTL_MS,
  RecipientProfile,
} from "../models/RecipientProfile.js";
import { runWorkerCommand } from "../queues/commandQueue.js";

const logger = createLogger("recipient-profile");

/** Platforms a profile can be fetched for. */
export const PROFILE_PLATFORMS = ["whatsapp", "telegram", "telegram_user"];

/**
 * How long a failed lookup is remembered. Without this, a chat the bot cannot
 * resolve is retried on every keystroke — the exact case that most deserves
 * to be cheap.
 */
const FAILURE_BACKOFF_MS = 10 * 60 * 1000;

/**
 * The cached profile for one recipient, refreshing behind the response when
 * it has aged out.
 *
 * @param {{platform: string, peerId: string}} params
 * @returns {Promise<object|null>} a plain profile, or null when the platform
 *   or id is not one we can look up
 */
export async function getRecipientProfile({ platform, peerId }) {
  if (!PROFILE_PLATFORMS.includes(platform)) return null;
  const id = String(peerId ?? "").trim();
  if (!id) return null;

  const cached = await RecipientProfile.findOne({ platform, peerId: id })
    .lean()
    .catch(() => null);

  if (shouldRefresh(cached)) {
    // Detached on purpose: the caller gets the cached row now, and the next
    // request picks up whatever this writes.
    refreshInBackground({ platform, peerId: id });
  }

  if (!cached) return placeholderFor({ platform, peerId: id });
  return withFreshPresenceOnly(cached);
}

/**
 * Fetch and store a profile. Runs in the worker.
 *
 * @param {{platform: string, peerId: string}} params
 * @returns {Promise<object>} the stored row's public fields
 */
export async function fetchAndStoreProfile({ platform, peerId }) {
  const id = String(peerId ?? "").trim();
  if (!PROFILE_PLATFORMS.includes(platform) || !id) {
    throw new Error("Invalid profile request");
  }

  try {
    const fetched = await fetchFor(platform, id);
    // A fetch that found no photo must not erase the one already cached: a
    // rate-limited CDN and "this chat has no picture" look identical here.
    const update = {
      platform,
      peerId: id,
      kind: fetched.kind ?? "unknown",
      name: fetched.name ?? null,
      username: fetched.username ?? null,
      memberCount: fetched.memberCount ?? null,
      presence: fetched.presence ?? null,
      presenceSeenAt: fetched.presenceSeenAt ?? null,
      presenceAt: fetched.presence ? new Date() : null,
      fetchedAt: new Date(),
      lastError: null,
    };
    if (fetched.image) {
      update.image = fetched.image;
      update.imageId = fetched.imageId ?? null;
    }

    await RecipientProfile.updateOne(
      { platform, peerId: id },
      { $set: update },
      { upsert: true },
    );
    return { ok: true };
  } catch (error) {
    // Recorded rather than thrown: a chat the operator has not started, or a
    // disconnected session, is an ordinary state for a preview and must not
    // retry on a queue backoff.
    await RecipientProfile.updateOne(
      { platform, peerId: id },
      {
        $set: {
          platform,
          peerId: id,
          fetchedAt: new Date(),
          lastError: String(error?.message ?? error).slice(0, 300),
        },
      },
      { upsert: true },
    ).catch(() => {});
    logger.debug(
      { err: error, platform, peerId: id },
      "Could not fetch a recipient profile",
    );
    return { ok: false };
  }
}

/**
 * @param {string} platform
 * @param {string} peerId
 * @returns {Promise<object>}
 */
async function fetchFor(platform, peerId) {
  if (platform === "whatsapp") {
    const { fetchChatProfile } = await import("./whatsapp.js");
    return fetchChatProfile(peerId);
  }
  if (platform === "telegram") {
    const { fetchChatProfile, getActiveToken } = await import(
      "./telegramApi.js"
    );
    const token = await getActiveToken();
    if (!token) throw new Error("Telegram is not connected");
    return fetchChatProfile(token, peerId);
  }
  const { fetchUserChatProfile } = await import("./telegramUserClient.js");
  return fetchUserChatProfile(peerId);
}

/**
 * @param {object|null} cached
 * @returns {boolean}
 */
function shouldRefresh(cached) {
  if (!cached) return true;
  const age = Date.now() - new Date(cached.fetchedAt ?? 0).getTime();
  if (cached.lastError) return age > FAILURE_BACKOFF_MS;
  // Presence ages far faster than a photo, so a row carrying presence is
  // refreshed on the presence clock even though its picture is still good.
  if (cached.presence && age > PRESENCE_TTL_MS) return true;
  return age > PROFILE_TTL_MS;
}

function refreshInBackground({ platform, peerId }) {
  runWorkerCommand(COMMANDS.FETCH_PROFILE, { platform, peerId }).catch(
    (error) => {
      logger.debug(
        { err: error, platform, peerId },
        "Profile refresh could not be queued",
      );
    },
  );
}

/**
 * Drop a presence that has aged out.
 *
 * Showing an hour-old "online" is the one failure this whole feature has to
 * avoid — it is not a stale detail, it is a false statement about a person.
 *
 * @param {object} cached
 * @returns {object}
 */
function withFreshPresenceOnly(cached) {
  if (isPresenceFresh(cached, PRESENCE_TTL_MS)) return cached;
  return { ...cached, presence: null, presenceSeenAt: null };
}

/**
 * What to show before the first fetch lands: the kind we can infer from the
 * id alone, and nothing else.
 *
 * @param {{platform: string, peerId: string}} params
 * @returns {object}
 */
function placeholderFor({ platform, peerId }) {
  const kind =
    platform === "whatsapp"
      ? waChatKind(peerId)
      : peerId.startsWith("-")
        ? "group"
        : "person";
  return {
    platform,
    peerId,
    kind: kind === "status" || kind === "unknown" ? "unknown" : kind,
    name: null,
    username: null,
    memberCount: null,
    imageId: null,
    presence: null,
    pending: true,
  };
}

/**
 * The stored image for one profile, loaded on its own so the base64 payload
 * never rides along with a list or a preview response.
 *
 * @param {{platform: string, peerId: string}} params
 * @returns {Promise<{image: string, imageId: string|null}|null>}
 */
export async function getProfileImage({ platform, peerId }) {
  if (!PROFILE_PLATFORMS.includes(platform)) return null;
  const doc = await RecipientProfile.findOne(
    { platform, peerId: String(peerId ?? "") },
    "image imageId updatedAt",
  )
    .select("+image")
    .lean();
  return doc?.image ? doc : null;
}
