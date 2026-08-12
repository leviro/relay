import { useTranslation } from "../lib/i18n.jsx";

/**
 * The list of files waiting to be sent.
 *
 * Split out of Compose because it is the one region whose markup depends on
 * something none of the rest does: the *kind* of media. An image is a
 * thumbnail that opens a lightbox, a video is a thumbnail with a play badge,
 * and audio and documents are an icon and a name — four layouts sharing one
 * remove button and one counter. Inline, that was ninety lines of nested
 * conditionals in the middle of the message card.
 *
 * Presentational: every piece of state and every handler comes from
 * `useComposeAttachments`, which is where the object-URL discipline lives.
 *
 * @param {object} props
 * @param {Array<{uid: string, file: File, preview: string|null}>} props.mediaFiles
 * @param {string} props.messageType
 * @param {() => void} props.onClearAll
 * @param {(index: number) => void} props.onRemove
 * @param {(file: object, kind: string) => void} props.onView
 *
 * Note what is *not* here: the audio scrubber. An attached voice note is shown
 * as a name and an icon in this grid; the transport with its progress bar is
 * in the live preview, beside the bubble the recipient will see. Passing the
 * audio state in here as well would only make it look like this component
 * owned it.
 */
export default function AttachmentList({
  mediaFiles,
  messageType,
  onClearAll,
  onRemove,
  onView,
}) {
  const { t } = useTranslation();
  if (mediaFiles.length === 0) return null;

  return (
    <div className="mb-4 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium flex items-center gap-2">
          <i className="fa-solid fa-paperclip text-primary" />
          {t("compose.attachedFiles", {
            count: mediaFiles.length,
          })}
        </span>
        <button
          type="button"
          onClick={onClearAll}
          className="btn btn-ghost btn-xs text-error gap-1"
        >
          <i className="fa-solid fa-trash" />
          {t("compose.clearAll")}
        </button>
      </div>
      <div
        className={`grid gap-2 ${mediaFiles.length > 1 ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4" : "grid-cols-1 max-w-28"}`}
      >
        {mediaFiles.map((f, index) => (
          <div
            key={f.uid}
            className={`relative group rounded-lg overflow-hidden bg-base-200 ${mediaFiles.length > 1 ? "aspect-square" : ["image", "video"].includes(messageType) ? "aspect-video" : "aspect-square"}`}
          >
            {messageType === "image" && (
              <button
                type="button"
                className="block w-full h-full"
                aria-label={t("compose.viewMedia", { title: f.file.name })}
                onClick={() => onView(f, "image")}
              >
                <img
                  src={f.preview}
                  alt={f.file.name}
                  className="w-full h-full object-cover"
                />
              </button>
            )}
            {messageType === "video" && (
              <div
                className="w-full h-full flex items-center justify-center bg-black relative cursor-pointer"
                onClick={() => onView(f, "video")}
                role="button"
                aria-label={t("compose.viewMedia", { title: f.file.name })}
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.currentTarget.click();
                  }
                }}
              >
                <video
                  src={f.preview}
                  className="w-full h-full object-contain"
                />
                <div className="absolute inset-0 flex items-center justify-center bg-black/30 hover:bg-black/40 transition-colors">
                  <i className="fa-solid fa-play text-white text-2xl" />
                </div>
              </div>
            )}
            {messageType === "audio" && (
              <div className="w-full h-full flex flex-col items-center justify-center p-2">
                <i className="fa-solid fa-music text-3xl text-primary mb-2" />
                <span className="text-xs text-center truncate w-full">
                  {f.file.name}
                </span>
              </div>
            )}
            {messageType === "document" && (
              <div className="w-full h-full flex flex-col items-center justify-center p-2">
                <i className="fa-solid fa-file-alt text-3xl text-primary mb-2" />
                <span className="text-xs text-center truncate w-full">
                  {f.file.name}
                </span>
              </div>
            )}
            {/* An icon font draws through a CSS pseudo-element, so a button
                whose only child is an `<i>` has no text, no `alt` and no
                accessible name at all — a screen reader announces "button" and
                gives no way to tell which of four attachments it discards. The
                gallery-pick tiles a little further down the page have carried
                `compose.removeItem` since they were written; these had not. */}
            <button
              type="button"
              aria-label={t("compose.removeItem", { title: f.file.name })}
              onClick={(event) => {
                event.stopPropagation();
                onRemove(index);
              }}
              className="absolute top-1 end-1 btn btn-circle btn-xs btn-error opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
