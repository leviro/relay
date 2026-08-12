import { formatTime } from "../../lib/date.js";
import { useTranslation } from "../../lib/i18n.jsx";
import { headerSubtitle } from "../../lib/recipientHeader.js";
import { toWhatsApp } from "../../lib/richText.js";
import { useRecipientProfile } from "../../lib/useRecipientProfile.js";
import MessagePreview, {
  PreviewHeader,
  PreviewPlatformToggle,
} from "../MessagePreview.jsx";
import PreviewBubble from "./PreviewBubble.jsx";

/** How many attachments the phone shows before collapsing the rest. */
const PREVIEW_LIMIT = 4;

/**
 * "What will they actually see?", in a phone-shaped box.
 *
 * The preview is the only part of Compose that reads *across* every domain —
 * the recipient decides the header, the message decides the body, and the
 * send selection decides the frame — so it takes all three rather than
 * pretending to belong to one of them.
 *
 * Two independent axes are easy to conflate and are not the same thing:
 * `previewPlatform` is which app's chrome the mockup wears, and it is local to
 * this component because it changes nothing about the send. The *frame* colour
 * comes from `sendPlatforms` instead — an operator sending to both wants to
 * check each rendering, but there is only one answer to "where is this going",
 * and that is the fact worth signalling.
 *
 * @param {object} props
 * @param {ReturnType<import("../../hooks/useComposeRecipient.js").default>} props.recipient
 * @param {ReturnType<import("../../hooks/useComposeMessage.js").default>} props.message
 * @param {string} props.previewPlatform
 * @param {(platform: string) => void} props.onPreviewPlatformChange
 */
export default function ComposePreview({
  recipient,
  message,
  previewPlatform,
  onPreviewPlatformChange,
}) {
  const { t } = useTranslation();
  const {
    targetType,
    target,
    telegramIdentity,
    telegramChatId,
    sendPlatforms,
    displayTargetName,
  } = recipient;
  const {
    messageType,
    text,
    caption,
    ptt,
    interactive,
    isInteractive,
    hasContent,
    previewAttachments,
    attachments,
  } = message;
  const { mediaFiles, attachmentCount, viewMedia } = attachments;

  const isTelegramPreview = previewPlatform === "telegram";

  // The header data for whichever platform the preview is currently showing.
  // Telegram's two identities are separate sources — the bot and the personal
  // account see different things about the same chat — so the platform key
  // carries the identity, not just "telegram".
  const previewProfilePlatform = isTelegramPreview
    ? telegramIdentity === "personal"
      ? "telegram_user"
      : "telegram"
    : "whatsapp";
  const { profile: recipientProfile } = useRecipientProfile({
    platform: previewProfilePlatform,
    target: isTelegramPreview ? telegramChatId : target,
    enabled: targetType !== "status",
  });
  const { subtitle: recipientSubtitle, online: recipientOnline } =
    headerSubtitle(recipientProfile, { t, formatTime });

  // Canonical markdown rendered to WhatsApp's own single-marker syntax, so the
  // phone mockup shows the literal text WhatsApp will receive and format.
  const previewText = toWhatsApp(text);
  const previewCaption = toWhatsApp(caption);

  const destinationFrameClass =
    sendPlatforms === "both"
      ? "preview-frame-both"
      : sendPlatforms === "telegram"
        ? "preview-frame-telegram"
        : "preview-frame-whatsapp";

  return (
    <div className="lg:col-span-5 xl:col-span-4 sticky top-24 hidden lg:block">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 ms-1">
        <h2 className="text-sm uppercase tracking-wide opacity-70 font-bold flex items-center gap-2">
          <i className="fa-solid fa-eye text-primary" />
          {t("compose.livePreview")}
        </h2>
        {targetType !== "status" && (
          <PreviewPlatformToggle
            value={previewPlatform}
            onChange={onPreviewPlatformChange}
          />
        )}
      </div>
      {/* The frame says where this message is going, before reading a word of
          it: WhatsApp green, Telegram blue, or split down the middle when it
          goes to both. A wrapper rather than a `border-image`, which does not
          follow a border radius. */}
      <div className={`rounded-[1.05rem] p-[3px] ${destinationFrameClass}`}>
        {/* `.mockup-phone` is an `inline-grid` whose one row is `auto`, so a
            long message made the *frame itself* grow to thousands of pixels
            instead of scrolling inside a phone-shaped box. `minmax(0, 1fr)`
            pins the row to the height the element's own `aspect-ratio` gives
            it, and the `min-h-0` below lets the content be shorter than its own
            max-content — which is what makes the chat area scrollable rather
            than clipped. */}
        <div className="mockup-phone grid-rows-[minmax(0,1fr)] rounded-xl! border-transparent shadow-2xl">
          <div className="display h-full min-h-0 w-full">
            {/* `flex flex-col` is doing real work: daisyUI 5 dropped the
                `artboard` classes, so this was a plain block and the `flex-1`
                on the chat area below resolved to nothing — which is why a long
                message ran past the bottom of the frame and was silently
                clipped by `overflow-hidden` instead of scrolling. */}
            <div
              className={`artboard artboard-demo phone-1 relative flex h-full flex-col justify-start overflow-hidden px-2 pt-12 ${
                isTelegramPreview ? "tg-chat-bg" : "whatsapp-bg"
              }`}
            >
              {targetType !== "status" && (
                <div className="absolute top-0 start-0 z-10 w-full shadow-md">
                  <PreviewHeader
                    platform={previewPlatform}
                    // The fetched name wins over the picker's label: it is what
                    // the recipient's own app shows, which is the whole point of
                    // asking for it.
                    name={recipientProfile?.name || displayTargetName}
                    subtitle={recipientSubtitle}
                    image={recipientProfile?.avatarUrl ?? null}
                    online={recipientOnline}
                  />
                </div>
              )}

              {targetType === "status" && (
                <div className="absolute inset-0 z-20 bg-black flex flex-col items-center justify-center">
                  {messageType === "text" && (
                    <div className="w-full h-full flex items-center justify-center p-8 text-center bg-black">
                      <div className="font-sans text-xl font-bold text-white break-words">
                        {previewText || t("compose.statusPlaceholder")}
                      </div>
                    </div>
                  )}
                  {messageType !== "text" && mediaFiles[0] && (
                    <div className="w-full h-full relative flex items-center justify-center bg-black">
                      {messageType === "image" && (
                        <img
                          src={mediaFiles[0].preview}
                          alt={t("compose.statusPreviewAlt")}
                          className="w-full h-full object-contain"
                        />
                      )}
                      {messageType === "video" && (
                        <video
                          src={mediaFiles[0].preview}
                          className="w-full h-full object-contain"
                        />
                      )}
                      {caption && (
                        <div className="absolute bottom-10 start-0 w-full p-2 text-center">
                          <span className="bg-black/50 text-white px-2 py-1 rounded text-sm">
                            {previewCaption}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                  {messageType !== "text" && attachmentCount === 0 && (
                    <div className="text-white/50 flex flex-col items-center">
                      <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-2" />
                      <span>{t("compose.waitingForMedia")}</span>
                    </div>
                  )}
                </div>
              )}

              {/* `min-h-0` + `overflow-y-auto`: the phone artboard is a fixed
                  size with `overflow-hidden`, so a long message used to run off
                  the bottom of the frame and simply vanish — the preview
                  stopped showing what would be sent. It now scrolls, which is
                  what the real chat does. */}
              {targetType !== "status" && (
                <div className="w-full min-h-0 flex-1 overflow-y-auto pt-2 flex flex-col gap-2 pb-4">
                  <div className="flex justify-center my-2">
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded shadow-sm ${
                        isTelegramPreview
                          ? "bg-black/20 text-white"
                          : "whatsapp-date-chip"
                      }`}
                    >
                      {t("preview.today")}
                    </span>
                  </div>

                  {hasContent ? (
                    <div className="space-y-1">
                      {(isInteractive || messageType === "text") && (
                        <MessagePreview
                          platform={previewPlatform}
                          type={messageType}
                          text={text}
                          interactive={interactive}
                        />
                      )}

                      {messageType !== "text" &&
                        previewAttachments
                          .slice(0, PREVIEW_LIMIT)
                          .map((f, idx) => (
                            <PreviewBubble
                              key={f.uid}
                              attachment={f}
                              index={idx}
                              messageType={messageType}
                              caption={caption ? previewCaption : ""}
                              ptt={ptt}
                              isTelegram={isTelegramPreview}
                              audio={attachments}
                              onView={viewMedia}
                            />
                          ))}

                      {previewAttachments.length > PREVIEW_LIMIT && (
                        <div className="chat chat-end w-full">
                          <div className="chat-bubble bg-base-300 text-base-content/60 text-xs">
                            {t("compose.moreFiles", {
                              count: previewAttachments.length - PREVIEW_LIMIT,
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="whatsapp-preview-muted flex-1 flex items-center justify-center text-sm">
                      <div className="text-center opacity-50">
                        <i className="fa-solid fa-message text-2xl mb-2" />
                        <p>{t("compose.startTyping")}</p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
