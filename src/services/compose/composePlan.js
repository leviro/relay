/**
 * What a compose request is asking for, and whether it can be done.
 *
 * `handleCompose` was 457 lines at a cyclomatic complexity of 110, and most of
 * that was not sending anything — it was working out which of four routes the
 * request takes and refusing the combinations that cannot work. Those two
 * questions are pure functions of the request, so they live here where they
 * can be read and tested without a socket, a queue or an upload.
 *
 * Every refusal returns a **message**, never a response: the caller owns the
 * status code and, more importantly, owns deleting the files the request had
 * already written. A validator that answered the request itself is how a
 * cleanup gets skipped.
 */

import {
  UNSUPPORTED_TYPES_BY_CHAT_KIND,
  waChatKind,
} from "../../lib/chatKind.js";
import { INTERACTIVE_TYPES } from "../../lib/interactiveMessage.js";

/** Everything a WhatsApp target can be sent. */
const WHATSAPP_TYPES = new Set([
  "text",
  "image",
  "video",
  "audio",
  "document",
  "album",
  ...INTERACTIVE_TYPES,
]);

/** Telegram takes everything except an album. */
const TELEGRAM_TYPES = new Set([
  "text",
  "image",
  "video",
  "audio",
  "document",
  ...INTERACTIVE_TYPES,
]);

/**
 * @param {unknown} value
 * @returns {boolean} a form field's "true"
 */
export function isTrue(value) {
  return value === true || value === "true";
}

/**
 * Which destinations and which route.
 *
 * The Telegram half is independent of the WhatsApp half: it is a chat picked
 * directly in Compose, not derived from the WhatsApp target and not a
 * ChannelLink mirror — so it applies whichever WhatsApp route is taken, and
 * "telegram only" skips the WhatsApp logic entirely.
 *
 * @param {object} body the compose form
 * @returns {{wantsWhatsApp: boolean, wantsTelegram: boolean,
 *   identity: "bot"|"personal", route: "telegram"|"label"|"local_group"|"single"}}
 */
export function planDestinations(body) {
  const { sendPlatforms = "whatsapp", targetType, target } = body;
  const wantsTelegram =
    sendPlatforms === "both" || sendPlatforms === "telegram";
  const wantsWhatsApp = sendPlatforms !== "telegram";

  return {
    wantsWhatsApp,
    wantsTelegram,
    // Which Telegram identity sends: the bot (Bot API) or the connected
    // personal account (MTProto). They reach different chats, so the choice
    // travels with the job all the way to the worker.
    identity: body.telegramIdentity === "personal" ? "personal" : "bot",
    route: !wantsWhatsApp
      ? "telegram"
      : targetType === "label"
        ? "label"
        : isLocalGroupTarget(targetType, target)
          ? "local_group"
          : "single",
  };
}

/** @param {string} targetType @param {unknown} target */
export function isLocalGroupTarget(targetType, target) {
  return (
    targetType === "contact_group" && String(target ?? "").startsWith("lg_")
  );
}

/**
 * Everything Telegram cannot do, checked before anything is queued.
 *
 * Checked here rather than at send time because a scheduled send would
 * otherwise fail days later, in a worker, with the operator long gone.
 *
 * @param {object} request
 * @param {boolean} request.wantsTelegram
 * @param {"bot"|"personal"} request.identity
 * @param {string} request.messageType
 * @param {string} [request.telegramChatId]
 * @param {string} [request.recurrence]
 * @returns {string|null} the refusal, or null
 */
export function telegramRefusal({
  wantsTelegram,
  identity,
  messageType,
  telegramChatId,
  recurrence,
}) {
  if (!wantsTelegram) return null;
  if (!telegramChatId) return "Select a Telegram chat";
  if (messageType === "album") {
    return "Albums are not supported for Telegram yet — send to WhatsApp only, or send the images as separate messages";
  }
  if (recurrence) {
    return "Recurring schedules are not supported for Telegram sends";
  }
  if (identity === "personal") {
    // MTProto has no equivalent of the Bot API's voice notes, polls or
    // keyboards.
    if (messageType === "audio") {
      return "Voice notes are not supported from the Telegram personal account — send them from the bot";
    }
    if (INTERACTIVE_TYPES.includes(messageType)) {
      return "Polls and interactive buttons can only be sent from the Telegram bot — switch the identity, or send to WhatsApp only";
    }
  }
  return null;
}

/**
 * Whether this message type can be sent to this destination at all, and
 * whether it carries what it needs.
 *
 * @param {object} request
 * @param {"whatsapp"|"telegram"} request.platform
 * @param {string} request.messageType
 * @param {string} [request.text]
 * @param {string[]} [request.mediaPaths]
 * @param {string} [request.jid] the resolved WhatsApp target, when there is one
 * @returns {string|null}
 */
export function contentRefusal({
  platform,
  messageType,
  text,
  mediaPaths = [],
  jid,
}) {
  const allowed = platform === "telegram" ? TELEGRAM_TYPES : WHATSAPP_TYPES;
  if (!allowed.has(messageType)) return "Invalid message type";

  // WhatsApp refuses a document in a channel, and a document or an album as a
  // status update. The compose form hides those combinations; this repeats the
  // rule because a template, the v1 API or a stale tab can all arrive with one,
  // and WhatsApp's own refusal surfaces as an opaque failure minutes later.
  if (platform === "whatsapp" && jid) {
    const unsupported = UNSUPPORTED_TYPES_BY_CHAT_KIND[waChatKind(jid)] ?? [];
    if (unsupported.includes(messageType)) {
      return `WhatsApp does not accept a ${messageType} message for this kind of chat`;
    }
  }

  // An interactive message carries its own payload; the checks below are about
  // text and files.
  if (INTERACTIVE_TYPES.includes(messageType)) return null;

  if (messageType === "text") {
    if (!text) return "Text is required for text messages";
    if (mediaPaths.length > 0) {
      return "Remove media files before sending a text message";
    }
    return null;
  }
  if (messageType === "album") {
    return mediaPaths.length < 2
      ? "At least two images or videos are required for an album"
      : null;
  }
  return mediaPaths.length === 0 ? "Media file is required" : null;
}

/**
 * Recurrence is per-message, and a campaign is a fan-out — there is no
 * "repeat this campaign" concept for the scheduler to hang a series on.
 *
 * @param {{recurrence?: string, route: string}} plan
 * @returns {string|null}
 */
export function recurrenceRefusal({ recurrence, route }) {
  if (!recurrence) return null;
  if (route === "label" || route === "local_group") {
    return "Recurring campaigns are not supported yet. Use a single recipient, WhatsApp group, channel, or status target.";
  }
  return null;
}

export default {
  planDestinations,
  telegramRefusal,
  contentRefusal,
  recurrenceRefusal,
  isLocalGroupTarget,
  isTrue,
};
