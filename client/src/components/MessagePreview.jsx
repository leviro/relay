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
 * it as separate tappable strips. Telegram sends the same poll through
 * `sendPoll` — its own message type, with square checkboxes and a Vote footer —
 * and turns buttons into either an inline keyboard under the bubble or a reply
 * keyboard over the input area, which are different places on the screen.
 *
 * Drawing either platform's shape for the other would defeat the only job this
 * component has: answering "what will they actually see?".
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
 * Colours WhatsApp and Telegram pick for a letter avatar when a chat has no
 * photo. Neither palette is ours to invent: the point of the fallback is that
 * it looks like the thing it is imitating.
 */
const AVATAR_COLORS = {
  whatsapp: ["#6b7d8c", "#a0714f", "#5b7c99", "#8d6e8e", "#4f8a70", "#96695a"],
  telegram: ["#e17076", "#7bc862", "#65aadd", "#a695e7", "#ee7aae", "#faa774"],
};

/**
 * A stable index into a palette, so the same contact keeps the same colour
 * between renders instead of flickering a new one on every keystroke.
 *
 * @param {string} value
 * @param {number} size
 * @returns {number}
 */
function paletteIndex(value, size) {
  let hash = 0;
  for (const char of String(value))
    hash = (hash * 31 + char.codePointAt(0)) | 0;
  return Math.abs(hash) % size;
}

/**
 * The chat photo, or the letter circle both apps fall back to.
 *
 * @param {{platform: string, name: string, image: string|null}} props
 */
function PreviewAvatar({ platform, name, image }) {
  const [failed, setFailed] = useState(false);
  const label = String(name ?? "").trim();
  const palette = AVATAR_COLORS[platform] ?? AVATAR_COLORS.whatsapp;

  if (image && !failed) {
    return (
      <img
        src={image}
        alt=""
        className="h-9 w-9 shrink-0 rounded-full object-cover"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <span
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[15px] font-medium text-white"
      style={{
        background: palette[paletteIndex(label || "?", palette.length)],
      }}
      aria-hidden="true"
    >
      {/* `codePointAt`-safe: `[...str][0]` keeps an emoji or a surrogate pair
          whole, where `str[0]` would render half a character. */}
      {[...label][0]?.toUpperCase() ?? "?"}
    </span>
  );
}

/**
 * The chat header, drawn the way each app actually draws it.
 *
 * The two differ in more than colour, and the differences are the recognisable
 * part: WhatsApp puts a video and a voice-call button before the overflow menu
 * and shows **no second line at all** unless it has presence to show, while
 * Telegram carries a permanent subtitle (members, subscribers, or last-seen)
 * and only an overflow menu. Both sit behind a back arrow, which is why the
 * icon is one of the allowlisted mirrored glyphs — it has to point back toward
 * the start edge in Arabic too.
 *
 * @param {object} props
 * @param {"whatsapp"|"telegram"} props.platform
 * @param {string} props.name
 * @param {string} [props.subtitle]
 * @param {string|null} [props.image]
 * @param {boolean} [props.online] render the subtitle as live presence
 */
export function PreviewHeader({ platform, name, subtitle, image, online }) {
  const isTelegram = platform === "telegram";

  return (
    <div
      className={`flex shrink-0 items-center gap-3 px-3 py-2 ${
        isTelegram ? "tg-topbar" : "wa-topbar"
      }`}
    >
      <i className="fa-solid fa-arrow-left shrink-0 text-base opacity-90" />
      <PreviewAvatar platform={platform} name={name} image={image} />

      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate text-[15px] font-semibold">{name}</p>
        {subtitle && (
          <p
            className={`truncate text-[11.5px] ${
              online ? "preview-presence-online" : "opacity-60"
            }`}
          >
            {subtitle}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-4 text-[15px] opacity-90">
        {!isTelegram && (
          <>
            <i className="fa-solid fa-video" />
            <i className="fa-solid fa-phone" />
          </>
        )}
        <i className="fa-solid fa-ellipsis-vertical" />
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
 * @param {string} [props.subtitle] second header line; omitted entirely when
 *   there is nothing true to say, rather than filled with a plausible guess
 * @param {string|null} [props.image] chat photo URL
 * @param {boolean} [props.online]
 * @param {import("react").ReactNode} props.children
 */
export function PreviewFrame({
  platform,
  title,
  subtitle,
  image = null,
  online = false,
  children,
}) {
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
        <PreviewHeader
          platform={platform}
          name={title}
          subtitle={subtitle}
          image={image}
          online={online}
        />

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
