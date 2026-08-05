/**
 * What each platform can honestly say about a recipient's presence.
 *
 * This is a short module with a long comment because the constraint is the
 * whole point, and it is easy to "fix" by inventing data:
 *
 * - **Telegram bots cannot see presence at all.** There is no field for it on
 *   `getChat`/ChatFullInfo and no method that returns one. Telegram withholds
 *   it from bots deliberately, as a privacy measure. A bot-sourced preview
 *   therefore shows *no* second line rather than a cheerful "online".
 * - **A Telegram user account can**, through MTProto's `UserStatus`, which is
 *   what the official apps read. Six constructors, mapped below.
 * - **WhatsApp** reports presence only after `presenceSubscribe`, only for
 *   individual chats, and only when the other account's "last seen" privacy
 *   allows it — and subscribing is an action taken against the account, not a
 *   free read. This app does not subscribe, so WhatsApp previews show the
 *   member/subscriber count they *do* know instead.
 *
 * The rule the rest of the code follows from this: an absent presence renders
 * as nothing at all. A preview that guesses is worse than a preview that is
 * quiet, because the operator cannot tell the guess from the truth.
 */

/** Presence values a profile may carry, in decreasing recency. */
export const PRESENCE_STATES = [
  "online",
  "recently",
  "withinWeek",
  "withinMonth",
  "longAgo",
  "offline",
];

/**
 * Map an MTProto `UserStatus` onto our vocabulary.
 *
 * The class name is matched rather than an `instanceof`, because the value
 * arrives from the MTProto layer as a plain object in some code paths (a
 * cached entity, a serialized update) and only sometimes as a class instance.
 *
 * @param {{className?: string, wasOnline?: number, expires?: number}|null} status
 * @returns {{presence: string, seenAt: Date|null}|null} null when Telegram
 *   itself does not know (`userStatusEmpty`, or no status at all)
 */
export function telegramPresence(status) {
  const className = status?.className || status?._ || "";

  switch (className) {
    case "UserStatusOnline":
      return { presence: "online", seenAt: null };
    case "UserStatusOffline": {
      // `wasOnline` is Unix seconds. The exact timestamp is only visible when
      // the other account shares it; otherwise Telegram sends one of the
      // fuzzy statuses below instead of lying with a precise time.
      const seconds = Number(status?.wasOnline ?? 0);
      return {
        presence: "offline",
        seenAt: seconds > 0 ? new Date(seconds * 1000) : null,
      };
    }
    case "UserStatusRecently":
      return { presence: "recently", seenAt: null };
    case "UserStatusLastWeek":
      return { presence: "withinWeek", seenAt: null };
    case "UserStatusLastMonth":
      return { presence: "withinMonth", seenAt: null };
    default:
      return null;
  }
}

/**
 * Whether a stored presence is still worth showing.
 *
 * "Online" goes stale in seconds — a preview left open for an hour must not
 * still claim the recipient is there. The fuzzy states (`recently`, and the
 * week/month buckets) describe a window rather than an instant, so they age
 * gracefully and are kept for the profile's full lifetime.
 *
 * @param {{presence?: string, presenceAt?: Date|string|null}} profile
 * @param {number} ttlMs how long a precise state stays valid
 * @param {number} [now]
 * @returns {boolean}
 */
export function isPresenceFresh(profile, ttlMs, now = Date.now()) {
  if (!profile?.presence) return false;
  if (profile.presence !== "online" && profile.presence !== "offline") {
    return true;
  }
  const at = profile.presenceAt ? new Date(profile.presenceAt).getTime() : 0;
  return Number.isFinite(at) && at > 0 && now - at < ttlMs;
}
