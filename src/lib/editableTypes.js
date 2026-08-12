import { UNSUPPORTED_TYPES_BY_CHAT_KIND, waChatKind } from "./chatKind.js";

/**
 * What a queued message may be changed *into*.
 *
 * Editing used to mean rewriting the words. An operator who scheduled a photo
 * and then wanted a video had to cancel the send and build it again from the
 * compose page — losing the recipient, the time and the recurrence in the
 * process, none of which they wanted to change.
 *
 * Nothing has been sent yet, so there is no technical reason the type cannot
 * change: the record is rewritten and the BullMQ job replaced, exactly as a
 * text edit already does. What there *are* are the same destination rules the
 * compose form applies, and they have to be applied again here — a message can
 * be scheduled to a channel as an image and retyped to a document, and only
 * this check stands between that and a send WhatsApp refuses.
 *
 * **A delivered message is a different question and this module does not
 * answer it.** WhatsApp's edit replaces the body text of a message that is
 * already on the recipient's phone; there is no operation that turns a
 * delivered photo into a video. `revisionWindows.js` holds that verdict.
 */

/** Every type the compose form can produce, in the order it offers them. */
export const ALL_MESSAGE_TYPES = [
  "text",
  "image",
  "video",
  "audio",
  "document",
  "album",
  "poll",
  "buttons",
  "list",
];

/** The types whose payload is built by the interactive builder. */
export const INTERACTIVE_TYPES = ["poll", "buttons", "list"];

/** The types that carry one or more files. */
export const MEDIA_TYPES = ["image", "video", "audio", "document", "album"];

/**
 * Types the Telegram Bot API cannot send at all, whichever identity is used.
 *
 * Albums go one way only: the app builds a WhatsApp album from an
 * `albumParentKey`, and there is no Bot API call with that shape.
 */
const TELEGRAM_UNSUPPORTED = ["album"];

/**
 * Types the *personal* Telegram account cannot send.
 *
 * MTProto is not the Bot API with a different token — it has no voice-note
 * message and no keyboards, so these exist only when a bot is sending.
 */
const TELEGRAM_PERSONAL_UNSUPPORTED = ["audio", ...INTERACTIVE_TYPES];

/**
 * Why this destination refuses this type, or null if it accepts it.
 *
 * Returns a reason key rather than a sentence: the caller is either an API
 * that words its own errors or a DTO handing the key to the client's
 * catalogue, and neither wants English baked in here.
 *
 * @param {string} type
 * @param {object} target
 * @param {"whatsapp"|"telegram"} target.platform
 * @param {string} [target.jid] the WhatsApp destination, when there is one
 * @param {"bot"|"personal"} [target.identity] the Telegram identity
 * @returns {"channel"|"status"|"telegram"|"telegramPersonal"|"unknown"|null}
 */
export function typeRefusal(type, { platform, jid, identity = "bot" } = {}) {
  if (!ALL_MESSAGE_TYPES.includes(type)) return "unknown";

  if (platform === "telegram") {
    if (TELEGRAM_UNSUPPORTED.includes(type)) return "telegram";
    if (identity === "personal" && TELEGRAM_PERSONAL_UNSUPPORTED.includes(type))
      return "telegramPersonal";
    return null;
  }

  const kind = waChatKind(jid);
  if ((UNSUPPORTED_TYPES_BY_CHAT_KIND[kind] ?? []).includes(type)) {
    return kind === "status" ? "status" : "channel";
  }
  return null;
}

/**
 * Every type this job could be changed into, itself included.
 *
 * The DTO puts this on the row so the dialog offers exactly what the endpoint
 * would accept — the same arrangement `revisionWindows.js` already has with
 * the edit and recall windows, and for the same reason: a dialog that offers
 * an action the server refuses is worse than one that explains why it cannot.
 *
 * @param {object} job a MessageQueue or TelegramMessage document
 * @param {"whatsapp"|"telegram"} platform
 * @returns {string[]}
 */
export function allowedTypesFor(job, platform) {
  const target =
    platform === "telegram"
      ? { platform, identity: job?.identity || "bot" }
      : { platform: "whatsapp", jid: job?.jid };
  return ALL_MESSAGE_TYPES.filter((type) => typeRefusal(type, target) === null);
}

/**
 * Whether the content offered matches the type asked for.
 *
 * Separate from the destination rules above because it fails for a different
 * reason and at a different time: "a channel takes no documents" is about who
 * it is going to and is knowable before anything is uploaded, while "an image
 * message needs an image" is about what arrived with the request.
 *
 * @param {string} type
 * @param {object} content
 * @param {string} [content.text]
 * @param {string[]} [content.mediaPaths]
 * @param {object} [content.interactive]
 * @returns {"text"|"media"|"album"|"interactive"|null} which part is missing
 */
export function contentGap(type, { text, mediaPaths = [], interactive } = {}) {
  if (INTERACTIVE_TYPES.includes(type)) {
    return interactive ? null : "interactive";
  }
  if (type === "album") {
    // One picture is a photo, not an album, and WhatsApp renders a
    // single-child album as a bare image anyway.
    return mediaPaths.length >= 2 ? null : "album";
  }
  if (MEDIA_TYPES.includes(type)) {
    return mediaPaths.length >= 1 ? null : "media";
  }
  return String(text ?? "").trim() ? null : "text";
}

export default {
  ALL_MESSAGE_TYPES,
  allowedTypesFor,
  contentGap,
  INTERACTIVE_TYPES,
  MEDIA_TYPES,
  typeRefusal,
};
