import { useMemo } from "react";
import { useTranslation } from "../lib/i18n.jsx";
import { interactivePreviewText } from "../lib/interactive.js";
import { toPreviewHtml } from "../lib/richText.js";

/**
 * A message rendered the way the recipient's app will actually render it.
 *
 * Two platforms, and they are not skins of one another. WhatsApp draws a poll
 * inside the bubble with its own vote rows, and hangs native-flow buttons under
 * it as separate tappable strips. Telegram has an inline keyboard that looks
 * nothing like that — and, more importantly, **this app does not send one**:
 * `services/messageMirror.js` mirrors an interactive message as its plain-text
 * rendering, because the Bot API has no equivalent of a WhatsApp list menu.
 *
 * So the Telegram side of this preview deliberately shows the flattened text
 * with a note saying so. A prettier lie — drawing an inline keyboard Telegram
 * will never receive — would be the worst possible outcome for a preview whose
 * entire job is to answer "what will they see?".
 *
 * @param {object} props
 * @param {"whatsapp"|"telegram"} props.platform
 * @param {string} props.type message type: text, image, poll, buttons, list…
 * @param {string} [props.text] canonical markdown body
 * @param {string} [props.caption] canonical markdown caption for media
 * @param {object} [props.interactive] poll / buttons / list payload
 * @param {import("react").ReactNode} [props.media] rendered attachments
 */
export default function MessagePreview({
  platform = "whatsapp",
  type = "text",
  text = "",
  caption = "",
  interactive = null,
  media = null,
}) {
  const { t } = useTranslation();
  const isTelegram = platform === "telegram";
  const isInteractive = ["poll", "buttons", "list"].includes(type);

  const time = useMemo(
    () =>
      new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    [],
  );

  // Telegram receives the flattened rendering, so that is what it previews.
  const body =
    isInteractive && isTelegram
      ? interactivePreviewText(type, interactive)
      : isInteractive
        ? interactive?.body || interactive?.name || ""
        : type === "text"
          ? text
          : caption;

  const bubble = isTelegram
    ? "tg-outgoing-bubble rounded-xl rounded-ee-sm"
    : "whatsapp-outgoing-bubble chat-bubble chat-bubble-success rounded-lg";

  return (
    <div className="flex w-full flex-col items-end gap-1">
      <div
        className={`${bubble} max-w-[88%] break-words px-2 py-1.5 text-sm shadow-sm`}
      >
        {media}

        {/* WhatsApp draws a poll as its own widget inside the bubble; the
            body text above it is the question, so it is not repeated. */}
        {!isTelegram && type === "poll" && (
          <WhatsAppPoll t={t} poll={interactive} />
        )}

        {(!isInteractive || isTelegram || type !== "poll") && body && (
          <div
            // `toPreviewHtml` already turns newlines into <br/>, so this must
            // not also be `whitespace-pre-wrap` — that doubles every break.
            className="[&_a]:underline"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: toPreviewHtml escapes first and only reintroduces its own recognized markup
            dangerouslySetInnerHTML={{ __html: toPreviewHtml(body) }}
          />
        )}

        {!isTelegram && interactive?.footer && type !== "poll" && (
          <div className="mt-1 text-[11px] opacity-60">
            {interactive.footer}
          </div>
        )}

        <Meta isTelegram={isTelegram} time={time} />
      </div>

      {/* Native flow renders below the bubble, not inside it — WhatsApp only. */}
      {!isTelegram && type === "buttons" && (
        <WhatsAppButtons buttons={interactive?.buttons ?? []} />
      )}
      {!isTelegram && type === "list" && (
        <WhatsAppListButton label={interactive?.buttonText} t={t} />
      )}

      {isTelegram && isInteractive && (
        <p className="max-w-[88%] text-end text-[11px] text-base-content/60">
          <i className="fa-solid fa-circle-info me-1" />
          {t("preview.telegramFlattened")}
        </p>
      )}
    </div>
  );
}

/** Timestamp plus receipt ticks, in each platform's own idiom. */
function Meta({ isTelegram, time }) {
  return (
    <div
      className={`mt-0.5 flex items-center justify-end gap-1 text-[9px] ${
        isTelegram ? "text-[#4fae4e]" : "opacity-60"
      }`}
    >
      <span className={isTelegram ? "opacity-80" : ""} dir="ltr">
        {time}
      </span>
      <i
        className={`fa-solid fa-check-double ${
          isTelegram ? "" : "text-blue-500"
        }`}
      />
    </div>
  );
}

/**
 * WhatsApp's poll widget: the question, then one row per option with an empty
 * radio and a zero-width result bar. Nobody has voted in a preview, which is
 * itself informative — it is what the recipient sees the instant it arrives.
 */
function WhatsAppPoll({ t, poll }) {
  const options = (poll?.options ?? []).filter((option) => option?.trim?.());
  const multiple = (poll?.selectableCount ?? 1) > 1;

  return (
    <div className="min-w-56">
      <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-wide opacity-60">
        <i className="fa-solid fa-chart-simple" />
        {multiple ? t("preview.pollMultiple") : t("preview.pollSingle")}
      </div>
      <div className="font-medium">{poll?.name}</div>
      <div className="mt-2 space-y-2">
        {options.map((option, index) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: options are positional and edited in place
            key={index}
            className="flex items-center gap-2"
          >
            <span className="h-4 w-4 shrink-0 rounded-full border border-current opacity-40" />
            <span className="flex-1 text-[13px]">{option}</span>
          </div>
        ))}
      </div>
      <div className="mt-2 border-t border-current/10 pt-1 text-center text-[11px] opacity-60">
        {t("preview.pollVotes", { count: 0 })}
      </div>
    </div>
  );
}

const BUTTON_ICONS = {
  reply: "fa-reply",
  url: "fa-arrow-up-right-from-square",
  call: "fa-phone",
  copy: "fa-copy",
};

/**
 * Native-flow buttons: full-width strips under the bubble, each showing the
 * icon WhatsApp puts on that action. The call-to-action types carry a second
 * line with the value they act on, which is how the operator confirms the copy
 * button will hand over the right code.
 */
function WhatsAppButtons({ buttons }) {
  const shown = buttons.filter((button) => button?.text?.trim());
  if (shown.length === 0) return null;

  return (
    <div className="w-[88%] space-y-1">
      {shown.map((button, index) => {
        const kind = button.type ?? "reply";
        const value = button.url || button.phoneNumber || button.copyCode;
        return (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: buttons are positional and edited in place
            key={index}
            className="whatsapp-outgoing-bubble rounded-lg px-2 py-1.5 text-center text-[13px] font-medium text-[#00a5f4] shadow-sm"
          >
            <span className="flex items-center justify-center gap-1.5">
              <i className={`fa-solid ${BUTTON_ICONS[kind]} text-[11px]`} />
              {button.text}
            </span>
            {kind !== "reply" && value && (
              <span
                dir="ltr"
                className="mt-0.5 block truncate text-[10px] font-normal opacity-50"
              >
                {value}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** A list menu is one strip that opens the sheet, not one strip per row. */
function WhatsAppListButton({ label, t }) {
  return (
    <div className="w-[88%]">
      <div className="whatsapp-outgoing-bubble rounded-lg px-2 py-1.5 text-center text-[13px] font-medium text-[#00a5f4] shadow-sm">
        <span className="flex items-center justify-center gap-1.5">
          <i className="fa-solid fa-list text-[11px]" />
          {label?.trim() || t("preview.listFallback")}
        </span>
      </div>
    </div>
  );
}

/**
 * The phone chrome around a preview: header, wallpaper and the day divider.
 *
 * Split out so both compose and the queue's edit dialog show the same frame,
 * and so the wallpaper — which is the single strongest cue for "which app is
 * this" — is chosen in one place.
 *
 * @param {object} props
 * @param {"whatsapp"|"telegram"} props.platform
 * @param {string} props.title contact or chat name
 * @param {string} [props.subtitle]
 * @param {import("react").ReactNode} props.children
 */
export function PreviewFrame({ platform, title, subtitle, children }) {
  const { t } = useTranslation();
  const isTelegram = platform === "telegram";

  return (
    <div
      className={`flex h-full flex-col overflow-hidden rounded-lg border ${
        isTelegram ? "border-[#5288c1]/40" : "border-[#128c7e]/40"
      }`}
    >
      <div
        className={`flex shrink-0 items-center gap-3 px-3 py-2 text-white ${
          isTelegram ? "bg-[#527da3]" : "bg-[#128c7e]"
        }`}
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/25">
          <i className="fa-solid fa-user text-sm" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{title}</p>
          <p className="truncate text-[11px] opacity-80">
            {subtitle ?? t("preview.online")}
          </p>
        </div>
        <i
          className={`fa-solid ${isTelegram ? "fa-ellipsis-vertical" : "fa-video"} text-sm opacity-80`}
        />
      </div>

      <div
        className={`flex-1 overflow-y-auto p-3 ${
          isTelegram ? "tg-chat-bg" : "whatsapp-chat-bg"
        }`}
      >
        <div className="mb-3 flex justify-center">
          <span
            className={`rounded px-2 py-0.5 text-[10px] shadow-sm ${
              isTelegram ? "bg-black/20 text-white" : "whatsapp-date-chip"
            }`}
          >
            {t("preview.today")}
          </span>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * The platform switch. Rendered as a segmented control rather than a checkbox
 * because it selects between two named things, not on/off.
 *
 * @param {object} props
 * @param {"whatsapp"|"telegram"} props.value
 * @param {(next: string) => void} props.onChange
 * @param {string[]} [props.available] platforms worth offering
 */
export function PreviewPlatformToggle({
  value,
  onChange,
  available = ["whatsapp", "telegram"],
}) {
  // Product names are never translated — an Arabic operator looks for the same
  // word the app itself shows.
  const OPTIONS = [
    { key: "whatsapp", label: "WhatsApp", icon: "fa-whatsapp" },
    { key: "telegram", label: "Telegram", icon: "fa-telegram" },
  ].filter((option) => available.includes(option.key));

  if (OPTIONS.length < 2) return null;

  return (
    <div className="join">
      {OPTIONS.map((option) => (
        <button
          type="button"
          key={option.key}
          className={`btn btn-xs join-item gap-1.5 ${
            value === option.key ? "btn-primary" : "btn-ghost"
          }`}
          aria-pressed={value === option.key}
          onClick={() => onChange(option.key)}
        >
          <i className={`fa-brands ${option.icon}`} />
          {option.label}
        </button>
      ))}
    </div>
  );
}
