import { useTranslation } from "../lib/i18n.jsx";

/**
 * Telegram's rendering of a poll and of the two keyboard shapes.
 *
 * Telegram supports all of this natively — `sendPoll`, an inline keyboard and
 * a reply keyboard — so the preview draws the real thing rather than the
 * flattened text it used to. The shapes are genuinely different from
 * WhatsApp's, which is the point of having a per-platform preview at all:
 *
 * - A **poll** is its own message with square checkboxes, a "Vote" footer and
 *   an anonymous/multiple-answers subtitle. It is not a card with radios.
 * - An **inline keyboard** hangs under the bubble as full-width buttons.
 * - A **reply keyboard** replaces the *input area* at the bottom of the chat,
 *   not the message — which is why it is drawn down there. An operator who
 *   expects buttons under the bubble and gets a changed keyboard is exactly
 *   the surprise this preview exists to prevent.
 */

/** How each composed button maps onto Telegram's own button vocabulary. */
const INLINE_ICONS = {
  url: "fa-arrow-up-right-from-square",
  copy: "fa-copy",
  // Telegram has no call button and refuses `tel:` in an inline URL, so a call
  // is sent as a copy-the-number button.
  call: "fa-copy",
};

/**
 * @param {{poll: object, time: string}} props
 */
export function TelegramPollCard({ poll, time }) {
  const { t } = useTranslation();
  const options = (poll?.options ?? []).filter((option) => option?.trim?.());
  const multiple = (poll?.selectableCount ?? 1) > 1;

  return (
    <div className="tg-outgoing-bubble w-[88%] overflow-hidden rounded-xl rounded-ee-sm shadow-sm">
      <div className="px-3 pt-2.5">
        <p className="text-[15px] font-semibold">{poll?.name}</p>
        <p className="mt-0.5 text-[12px] opacity-60">
          {multiple
            ? t("preview.tgPollMultiple")
            : t("preview.tgPollAnonymous")}
        </p>
      </div>

      <div className="mt-2 space-y-3 px-3">
        {options.map((option, index) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: options are positional and edited in place
            key={index}
            className="flex items-center gap-3"
          >
            {/* Square, not round: Telegram uses a checkbox here, and the shape
                is the fastest way to tell the two platforms apart. */}
            <span className="h-5 w-5 shrink-0 rounded border-2 border-current opacity-40" />
            <span className="flex-1 text-[15px]">{option}</span>
          </div>
        ))}
      </div>

      <div className="mt-3 border-t border-current/10 py-2 text-center text-[14px] font-medium text-[#3390ec]">
        {t("preview.tgVote")}
      </div>

      <div className="flex items-center justify-end gap-1 px-3 pb-1.5 text-[9px] text-[#4fae4e]">
        <span dir="ltr" className="opacity-80">
          {time}
        </span>
        <i className="fa-solid fa-check-double" />
      </div>
    </div>
  );
}

/**
 * The inline keyboard: full-width buttons attached under the bubble.
 *
 * @param {{buttons: object[]}} props
 */
export function TelegramInlineKeyboard({ buttons }) {
  const shown = buttons.filter((button) => button?.text?.trim());
  if (shown.length === 0) return null;

  return (
    <div className="w-[88%] space-y-0.5">
      {shown.map((button, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: buttons are positional and edited in place
          key={index}
          className="tg-inline-button flex items-center justify-center gap-2 rounded-lg py-2 text-[14px]"
        >
          <span className="truncate">{button.text}</span>
          <i
            className={`fa-solid ${INLINE_ICONS[button.type ?? "url"]} text-[10px] opacity-70`}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * The reply keyboard, drawn where it actually appears: over the message input
 * at the bottom of the chat. Tapping one sends its text as an ordinary
 * message, which is what makes it the right match for a WhatsApp quick reply.
 *
 * @param {{labels: string[]}} props
 */
export function TelegramReplyKeyboard({ labels }) {
  const { t } = useTranslation();
  const shown = labels.filter(Boolean);
  if (shown.length === 0) return null;

  return (
    <div className="tg-reply-keyboard mt-2 space-y-1 rounded-lg p-1.5">
      <p className="px-1 pb-0.5 text-[10px] opacity-60">
        {t("preview.tgReplyKeyboard")}
      </p>
      {shown.map((label, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional and edited in place
          key={index}
          className="tg-reply-key truncate rounded-md py-2 text-center text-[14px]"
        >
          {label}
        </div>
      ))}
    </div>
  );
}
