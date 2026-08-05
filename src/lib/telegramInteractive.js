/**
 * Interactive messages on Telegram.
 *
 * Telegram has first-class support for all of this — `sendPoll` for polls and
 * `reply_markup` for buttons — so a message composed once can go to either
 * platform. What differs is the *shape* of the button, and the mapping is not
 * one-to-one:
 *
 * | Composed as | Telegram sends                          |
 * | ----------- | --------------------------------------- |
 * | poll        | `sendPoll` (native, with its own UI)     |
 * | url button  | inline `url` button                     |
 * | copy button | inline `copy_text` button (Bot API 8.0+) |
 * | call button | inline `copy_text` with the number       |
 * | reply button| reply keyboard — tapping sends the text  |
 * | list menu   | reply keyboard, one button per row       |
 *
 * Two of those deserve their reasons written down, because they look like
 * shortcuts and are not:
 *
 * **Call becomes copy.** Telegram's inline `url` accepts only http(s) and
 * `tg://`, so a `tel:` button is rejected by the API outright. Copying the
 * number is the closest thing that works everywhere and needs no backend.
 *
 * **Quick replies become a reply keyboard, not `callback_data`.** A
 * `callback_data` button requires the bot to answer a `callback_query`, and
 * this app has no inbound receiver at all (see CLAUDE.md) — the recipient
 * would tap and watch a spinner that never resolves. A reply keyboard sends
 * the button's text back as an ordinary message, which is exactly what a
 * WhatsApp quick reply does, and it works with no receiver.
 *
 * A message carries one `reply_markup`, so quick replies and call-to-action
 * buttons cannot travel together. That is rejected at compose time rather than
 * silently dropping half of them.
 */

/** Telegram's own limits. Exceeding them fails the send with a 400. */
export const TELEGRAM_POLL_MAX_OPTIONS = 12;
export const TELEGRAM_POLL_MIN_OPTIONS = 2;
export const TELEGRAM_POLL_QUESTION_MAX = 300;
export const TELEGRAM_POLL_OPTION_MAX = 100;

/** Buttons whose Telegram form is an inline keyboard entry. */
const CTA_TYPES = ["url", "call", "copy"];

const isReply = (button) => (button?.type ?? "reply") === "reply";

/**
 * `sendPoll` parameters for a normalized poll payload.
 *
 * @param {{name: string, options: string[], selectableCount?: number}} poll
 * @param {string|number} chatId
 * @returns {object} params for `sendPoll`
 */
export function buildTelegramPoll(poll, chatId) {
  const question = String(poll?.name ?? "").trim();
  const options = (poll?.options ?? [])
    .map((option) => String(option ?? "").trim())
    .filter(Boolean);

  if (!question) throw new Error("A poll needs a question");
  if (question.length > TELEGRAM_POLL_QUESTION_MAX) {
    throw new Error(
      `Telegram limits a poll question to ${TELEGRAM_POLL_QUESTION_MAX} characters`,
    );
  }
  if (options.length < TELEGRAM_POLL_MIN_OPTIONS) {
    throw new Error(
      `A poll needs at least ${TELEGRAM_POLL_MIN_OPTIONS} options`,
    );
  }
  if (options.length > TELEGRAM_POLL_MAX_OPTIONS) {
    throw new Error(
      `Telegram allows at most ${TELEGRAM_POLL_MAX_OPTIONS} poll options`,
    );
  }
  const tooLong = options.find(
    (option) => option.length > TELEGRAM_POLL_OPTION_MAX,
  );
  if (tooLong) {
    throw new Error(
      `Telegram limits a poll option to ${TELEGRAM_POLL_OPTION_MAX} characters`,
    );
  }

  return {
    chat_id: chatId,
    question,
    // Bot API 7.3 takes options as InputPollOption objects; a bare string array
    // is the pre-7.3 form and is silently ignored by current servers.
    options: options.map((text) => ({ text })),
    allows_multiple_answers: (poll?.selectableCount ?? 1) > 1,
    is_anonymous: true,
  };
}

/**
 * The `reply_markup` for a buttons or list payload, plus which kind it is so
 * the caller can explain it.
 *
 * @param {"buttons"|"list"} type
 * @param {object} payload already normalized by `lib/interactiveMessage.js`
 * @returns {{replyMarkup: object, kind: "inline"|"keyboard"}}
 */
export function buildTelegramReplyMarkup(type, payload) {
  if (type === "list") {
    const rows = (payload?.sections ?? [])
      .flatMap((section) => section?.rows ?? [])
      .map((row) => String(row?.title ?? "").trim())
      .filter(Boolean);
    if (rows.length === 0)
      throw new Error("A list menu needs at least one row");

    return {
      kind: "keyboard",
      replyMarkup: {
        // One per row: a reply keyboard is a vertical stack, and cramming two
        // options side by side makes long titles unreadable.
        keyboard: rows.map((text) => [{ text }]),
        resize_keyboard: true,
        one_time_keyboard: true,
        input_field_placeholder:
          String(payload?.buttonText ?? "").trim() || undefined,
      },
    };
  }

  const buttons = (payload?.buttons ?? []).filter((button) =>
    String(button?.text ?? "").trim(),
  );
  if (buttons.length === 0) throw new Error("Add at least one button");

  const replies = buttons.filter(isReply);
  const ctas = buttons.filter((button) => !isReply(button));

  if (replies.length > 0 && ctas.length > 0) {
    throw new Error(
      "Telegram carries one keyboard per message, so quick replies and link/call/copy buttons cannot be combined — send them as two messages",
    );
  }

  if (replies.length > 0) {
    return {
      kind: "keyboard",
      replyMarkup: {
        keyboard: replies.map((button) => [{ text: button.text.trim() }]),
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    };
  }

  return {
    kind: "inline",
    replyMarkup: {
      inline_keyboard: ctas.map((button) => [inlineButton(button)]),
    },
  };
}

/**
 * @param {object} button
 * @returns {object} an InlineKeyboardButton
 */
function inlineButton(button) {
  const text = String(button.text ?? "").trim();
  const kind = button.type ?? "reply";

  if (kind === "url") {
    const url = String(button.url ?? "").trim();
    // Telegram rejects anything that is not http(s) or tg://, and a rejected
    // button fails the whole send rather than dropping the button.
    if (!/^https?:\/\//i.test(url)) {
      throw new Error("A link button needs an http or https URL");
    }
    return { text, url };
  }

  if (kind === "call") {
    const number = String(button.phoneNumber ?? "").trim();
    if (!number) throw new Error("A call button needs a phone number");
    // Telegram has no call button and refuses `tel:` in `url`; copying the
    // number is the closest equivalent that works without a backend.
    return { text, copy_text: { text: number } };
  }

  const code = String(button.copyCode ?? "").trim();
  if (!code) throw new Error("A copy button needs the text to copy");
  return { text, copy_text: { text: code } };
}

/**
 * Whether this payload can be sent to Telegram at all, and why not if it
 * cannot. Used by the compose form so the platform tabs explain themselves
 * instead of the send failing later.
 *
 * @param {"poll"|"buttons"|"list"} type
 * @param {object} payload
 * @returns {{ok: true} | {ok: false, reason: string}}
 */
export function checkTelegramInteractive(type, payload) {
  try {
    if (type === "poll") buildTelegramPoll(payload, 0);
    else buildTelegramReplyMarkup(type, payload);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}
