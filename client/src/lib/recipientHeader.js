/**
 * The chat header's second line.
 *
 * Every branch here is about *not* saying something untrue. WhatsApp shows no
 * subtitle at all for a contact whose presence it cannot read, and that is the
 * behaviour reproduced: when nothing is known, this returns null and the
 * header renders a single line, exactly like the real app. The tempting
 * alternative — a permanent "online" — is a statement about a person that the
 * app has no basis for.
 *
 * What each platform can actually supply is documented in
 * `src/lib/presence.js`; the short version is that only the Telegram personal
 * account (MTProto) has presence at all.
 */

/** Presence values that carry their own phrasing. */
const PRESENCE_KEYS = {
  online: "preview.presenceOnline",
  recently: "preview.presenceRecently",
  withinWeek: "preview.presenceWithinWeek",
  withinMonth: "preview.presenceWithinMonth",
  longAgo: "preview.presenceLongAgo",
};

/**
 * @param {object|null} profile a recipient profile DTO
 * @param {object} options
 * @param {(key: string, values?: object) => string} options.t
 * @param {(value: string) => string} [options.formatTime] renders a last-seen
 *   timestamp; omitted means the exact time is not shown
 * @returns {{subtitle: string|null, online: boolean}}
 */
export function headerSubtitle(profile, { t, formatTime } = {}) {
  if (!profile) return { subtitle: null, online: false };

  if (profile.presence) {
    if (profile.presence === "offline") {
      // Telegram only sends an exact timestamp when the other account shares
      // it; without one, "recently" is the most precise thing that is true.
      const when =
        profile.presenceSeenAt && formatTime
          ? formatTime(profile.presenceSeenAt)
          : null;
      return {
        subtitle: when
          ? t("preview.presenceLastSeen", { when })
          : t("preview.presenceRecently"),
        online: false,
      };
    }
    const key = PRESENCE_KEYS[profile.presence];
    if (key) {
      return { subtitle: t(key), online: profile.presence === "online" };
    }
  }

  if (profile.memberCount) {
    const key =
      profile.kind === "channel"
        ? "preview.subscriberCount"
        : "preview.memberCount";
    return {
      subtitle: t(key, { count: profile.memberCount }),
      online: false,
    };
  }

  // A username is the one thing Telegram shows under a bot's name when it has
  // nothing else, and it is always true.
  if (profile.username) {
    return { subtitle: `@${profile.username}`, online: false };
  }

  return { subtitle: null, online: false };
}

export default { headerSubtitle };
