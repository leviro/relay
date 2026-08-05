import { useMemo, useState } from "react";
import { useTranslation } from "../lib/i18n.jsx";
import { PreviewOverlayContext } from "../lib/previewOverlay.js";
import { toPreviewHtml } from "../lib/richText.js";
import {
  TelegramInlineKeyboard,
  TelegramPollCard,
  TelegramReplyKeyboard,
} from "./TelegramInteractive.jsx";
import {
  WhatsAppButtonsCard,
  WhatsAppListCard,
  WhatsAppPollCard,
} from "./WhatsAppInteractive.jsx";

/**
 * A message rendered the way the recipient's app will actually render it.
 *
 * Two platforms, and they are not skins of one another. WhatsApp draws a poll
 * inside the bubble with its own vote rows, and hangs native-flow buttons under
 * it as separate tappable strips.
 *
 * The Telegram side deliberately shows the *flattened text* instead, because
 * that is what this app actually sends: interactive messages are WhatsApp-only
 * here, and a mirrored one goes out as its plain-text rendering. Telegram
 * itself is not the limitation — the Bot API has `sendPoll` and inline
 * keyboards — but drawing an inline keyboard this app will never send would be
 * the worst possible outcome for a preview whose entire job is to answer
 * "what will they see?".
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

  // Telegram has no footer concept, so a footer is sent as part of the body —
  // and the preview has to show it in the same place, or the operator is
  // reading a message that is missing a line.
  const body = isInteractive
    ? isTelegram
      ? [interactive?.body, interactive?.footer]
          .map((part) => String(part ?? "").trim())
          .filter(Boolean)
          .join("\n\n")
      : interactive?.body || interactive?.name || ""
    : type === "text"
      ? text
      : caption;

  // Which Telegram keyboard this payload becomes. A quick reply is a reply
  // keyboard (tapping sends the text back, needing no callback receiver);
  // link/call/copy are an inline keyboard. A list menu is a reply keyboard of
  // its rows, since Telegram has no selection sheet.
  const telegramButtons =
    type === "buttons" ? (interactive?.buttons ?? []) : [];
  const telegramReplies = telegramButtons.filter(
    (button) => (button?.type ?? "reply") === "reply",
  );
  const telegramCtas = telegramButtons.filter(
    (button) => (button?.type ?? "reply") !== "reply",
  );
  const telegramListRows =
    type === "list"
      ? (interactive?.sections ?? [])
          .flatMap((section) => section?.rows ?? [])
          .map((row) => row?.title)
      : [];

  const bubble = isTelegram
    ? "tg-outgoing-bubble rounded-xl rounded-ee-sm"
    : "whatsapp-outgoing-bubble chat-bubble chat-bubble-success rounded-lg";

  // WhatsApp draws an interactive message as a wide card on the *recipient's*
  // side, not as an outgoing bubble — so the preview aligns it to the start and
  // hands off to the components that reproduce the real card.
  if (isInteractive && isTelegram && type === "poll") {
    return (
      <div className="flex w-full flex-col items-end gap-1">
        <TelegramPollCard poll={interactive} time={time} />
      </div>
    );
  }

  if (isInteractive && !isTelegram) {
    return (
      <div className="flex w-full flex-col items-start gap-1">
        {type === "poll" && <WhatsAppPollCard poll={interactive} time={time} />}
        {type === "buttons" && (
          <WhatsAppButtonsCard payload={interactive} time={time} />
        )}
        {type === "list" && (
          <WhatsAppListCard payload={interactive} time={time} />
        )}
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col items-end gap-1">
      <div
        className={`${bubble} max-w-[88%] break-words px-2 py-1.5 text-sm shadow-sm`}
      >
        {media}

        {body && (
          <div
            // `toPreviewHtml` already turns newlines into <br/>, so this must
            // not also be `whitespace-pre-wrap` — that doubles every break.
            className="[&_a]:underline"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: toPreviewHtml escapes first and only reintroduces its own recognized markup
            dangerouslySetInnerHTML={{ __html: toPreviewHtml(body) }}
          />
        )}

        <Meta isTelegram={isTelegram} time={time} />
      </div>

      {isTelegram && telegramCtas.length > 0 && (
        <TelegramInlineKeyboard buttons={telegramCtas} />
      )}
      {isTelegram && telegramReplies.length > 0 && (
        <TelegramReplyKeyboard
          labels={telegramReplies.map((button) => button.text)}
        />
      )}
      {isTelegram && telegramListRows.length > 0 && (
        <TelegramReplyKeyboard labels={telegramListRows} />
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

  // `useState` rather than `useRef` for the overlay node: a ref does not
  // re-render, so the first paint would portal into null and the sheet would
  // never appear until something else happened to update.
  const [overlay, setOverlay] = useState(null);

  return (
    <PreviewOverlayContext.Provider value={overlay}>
      <div
        className={`relative flex h-full flex-col overflow-hidden rounded-lg border ${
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

        {/* Sits above the chat, clipped to the frame. `pointer-events-none` so an
          empty overlay never swallows a click meant for the message below. */}
        <div
          ref={setOverlay}
          className="pointer-events-none absolute inset-0 z-20"
        />
      </div>
    </PreviewOverlayContext.Provider>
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
