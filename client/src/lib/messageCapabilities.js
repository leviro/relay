/**
 * Which message types each destination can actually carry.
 *
 * The compose form offers one set of type tabs for every destination, but the
 * destinations do not agree: a WhatsApp channel takes no documents, a Telegram
 * personal account cannot send an interactive message at all, and neither
 * Telegram path sends an album as an album. Offering a tab that cannot work
 * means the operator finds out from a failed job — or worse, from a send that
 * quietly delivered less than they composed.
 *
 * So this returns the *reason* a type is unavailable, not just a boolean: a
 * disabled tab with no explanation is its own kind of bug.
 *
 * The rule for "both" is intersection, deliberately. A type only one platform
 * supports would half-send, and half a broadcast is the failure mode hardest
 * to notice after the fact.
 */

/** WhatsApp's own limits, keyed by the compose form's target type. */
export const WHATSAPP_UNSUPPORTED = {
  channel: ["document"],
  status: ["document", "album"],
};

/** Types the Telegram personal account (MTProto) cannot send. */
const TELEGRAM_PERSONAL_UNSUPPORTED = ["poll", "buttons", "list"];

/**
 * Types no Telegram path sends faithfully.
 *
 * An album is one message of several photos. This app sends Telegram media one
 * file at a time, so an album would arrive as its first file only — the rest
 * silently dropped. Until that goes through `sendMediaGroup`, refusing is the
 * honest answer.
 */
const TELEGRAM_UNSUPPORTED = ["album"];

/**
 * @param {string} type the composed message type
 * @param {object} context
 * @param {"whatsapp"|"telegram"|"both"} context.sendPlatforms
 * @param {"bot"|"personal"} [context.telegramIdentity]
 * @param {string} [context.targetType] the WhatsApp target kind
 * @returns {{key: string, values?: object}|null} a translation key explaining
 *   why the type is unavailable, or null when it is fine
 */
export function unsupportedReason(
  type,
  { sendPlatforms, telegramIdentity = "bot", targetType } = {},
) {
  const usesWhatsApp = sendPlatforms !== "telegram";
  const usesTelegram = sendPlatforms !== "whatsapp";

  if (usesWhatsApp && (WHATSAPP_UNSUPPORTED[targetType] ?? []).includes(type)) {
    return {
      key:
        targetType === "status"
          ? "compose.unsupportedOnStatus"
          : "compose.unsupportedOnChannel",
    };
  }

  if (usesTelegram) {
    if (TELEGRAM_UNSUPPORTED.includes(type)) {
      return { key: "compose.unsupportedTelegramAlbum" };
    }
    if (
      telegramIdentity === "personal" &&
      TELEGRAM_PERSONAL_UNSUPPORTED.includes(type)
    ) {
      return { key: "compose.unsupportedTelegramPersonal" };
    }
  }

  return null;
}

/**
 * @param {string} type
 * @param {object} context see `unsupportedReason`
 * @returns {boolean}
 */
export function isTypeSupported(type, context) {
  return unsupportedReason(type, context) === null;
}

export default { unsupportedReason, isTypeSupported, WHATSAPP_UNSUPPORTED };
