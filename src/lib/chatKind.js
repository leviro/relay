/**
 * What kind of chat a WhatsApp JID or a Telegram chat is.
 *
 * The links page groups mirroring rules by shape — channel to channel, group to
 * group, person to person, and the mixed pairs — and that only works if both
 * sides are classified the same way. WhatsApp encodes the kind in the JID
 * suffix; Telegram carries it as a `type` field with four values, two of which
 * (`group` and `supergroup`) are the same thing from a mirroring point of view.
 *
 * Normalizing both to one small vocabulary is what lets a single filter mean
 * "group ↔ group" without the caller knowing either platform's conventions.
 */

/** The shared vocabulary. */
export const CHAT_KINDS = ["person", "group", "channel", "status", "unknown"];

/**
 * Message types WhatsApp refuses for a given kind of chat.
 *
 * A channel (newsletter) carries no documents, and a status update carries
 * neither documents nor albums. Everything else — including a document to a
 * person or a group — is accepted, which is why this is a short deny-list
 * rather than a per-kind allow-list.
 *
 * Keyed by `waChatKind`, so the compose form (which knows its target type) and
 * the controller (which only has the JID) can apply the same rule.
 */
export const UNSUPPORTED_TYPES_BY_CHAT_KIND = {
  channel: ["document"],
  status: ["document", "album"],
};

/**
 * @param {string|null|undefined} jid
 * @returns {"person"|"group"|"channel"|"status"|"unknown"}
 */
export function waChatKind(jid) {
  const value = String(jid ?? "");
  if (!value) return "unknown";
  if (value === "status@broadcast") return "status";
  if (value.endsWith("@g.us")) return "group";
  if (value.endsWith("@newsletter")) return "channel";
  // `@lid` is the privacy-preserving identifier WhatsApp now hands out for an
  // individual in some contexts; it is the same kind of counterpart as
  // `@s.whatsapp.net`.
  if (value.endsWith("@s.whatsapp.net") || value.endsWith("@lid")) {
    return "person";
  }
  return "unknown";
}

/**
 * @param {string|null|undefined} type a TelegramChat `type`
 * @returns {"person"|"group"|"channel"|"unknown"}
 */
export function telegramChatKind(type) {
  switch (type) {
    case "private":
      return "person";
    case "group":
    case "supergroup":
      // A supergroup is a group that outgrew the original limit. Nothing about
      // mirroring treats them differently, and splitting them here would make
      // the "group ↔ group" filter miss half the rules it should match.
      return "group";
    case "channel":
      return "channel";
    default:
      return "unknown";
  }
}

/**
 * A stable key for a link's shape, used by the filter and by the badge.
 *
 * Ordered WhatsApp-first, matching how the table reads left to right, so
 * `group-channel` is a WhatsApp group mirroring a Telegram channel and
 * `channel-group` is the reverse. They are genuinely different rules.
 *
 * @param {string} waKind
 * @param {string} telegramKind
 * @returns {string}
 */
export function linkShape(waKind, telegramKind) {
  return `${waKind}-${telegramKind}`;
}

/**
 * Whether both sides are the same kind — the "like for like" filter the links
 * page offers as a shortcut, since that is what most rules are.
 *
 * @param {string} waKind
 * @param {string} telegramKind
 */
export function isMatchedShape(waKind, telegramKind) {
  return waKind === telegramKind && waKind !== "unknown";
}
