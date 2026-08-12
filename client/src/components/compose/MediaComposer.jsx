import { useTranslation } from "../../lib/i18n.jsx";
import AttachmentList from "../AttachmentList.jsx";
import MarkdownEditor from "../MarkdownEditor.jsx";

/** Gallery icons for the kinds that have no thumbnail of their own. */
const GALLERY_TYPE_ICONS = {
  video: "fa-film",
  audio: "fa-music",
  document: "fa-file-lines",
};

/** Only these render in a lightbox; a document opens nothing. */
function isViewable(mediaType) {
  return mediaType === "image" || mediaType === "video";
}

/**
 * Everything below the type strip when the message carries files.
 *
 * Uploads and gallery picks look like one list to the recipient and are two
 * lists here, because they travel differently — an upload is multipart, a pick
 * is an id the server copies out of the gallery. They are shown together for
 * the same reason the preview merges them, but the "save these to the gallery"
 * checkbox belongs only to the uploads, which is why it is disabled when there
 * are none.
 *
 * @param {object} props
 * @param {ReturnType<import("../../hooks/useComposeMessage.js").default>} props.message
 * @param {string} props.targetType
 * @param {() => void} props.onOpenGallery
 */
export default function MediaComposer({ message, targetType, onOpenGallery }) {
  const { t } = useTranslation();
  const { messageType, caption, setCaption, ptt, setPtt, acceptTypes } =
    message;
  const {
    mediaFiles,
    galleryPicks,
    setGalleryPicks,
    saveToGallery,
    setSaveToGallery,
    setViewingMedia,
    handleFileChange,
    removeMedia,
    clearAllMedia,
    viewMedia,
  } = message.attachments;

  const typeLabel = t(`messageType.${messageType}`, {
    defaultValue: messageType,
  });

  return (
    <div>
      <AttachmentList
        mediaFiles={mediaFiles}
        messageType={messageType}
        onClearAll={clearAllMedia}
        onRemove={removeMedia}
        onView={viewMedia}
      />

      <div className="border-2 border-dashed border-base-300 rounded-xl p-6 text-center hover:border-primary hover:bg-base-200/30 transition-all cursor-pointer relative group">
        <input
          type="file"
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
          accept={acceptTypes}
          onChange={handleFileChange}
          multiple
        />
        <div className="flex flex-col items-center gap-2">
          <div className="w-12 h-12 rounded-full bg-base-200 group-hover:bg-primary/10 group-hover:text-primary flex items-center justify-center transition-colors">
            <i className="fa-solid fa-cloud-arrow-up text-2xl" />
          </div>
          <p className="font-medium">
            {mediaFiles.length === 0
              ? t("compose.clickToUpload", { type: typeLabel })
              : t("compose.addMore", { type: typeLabel })}
          </p>
          <p className="text-xs opacity-50">{t("compose.multipleFiles")}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="button"
          className="btn btn-outline btn-sm gap-2"
          onClick={onOpenGallery}
        >
          <i className="fa-solid fa-images" />
          {t("compose.chooseFromGallery")}
        </button>
        <label className="label cursor-pointer justify-start gap-2">
          <input
            type="checkbox"
            className="checkbox checkbox-sm"
            checked={saveToGallery}
            disabled={mediaFiles.length === 0}
            onChange={(event) => setSaveToGallery(event.target.checked)}
          />
          <span className="text-sm">{t("compose.saveToGallery")}</span>
        </label>
      </div>

      {galleryPicks.length > 0 && (
        <div className="mt-3 rounded-box border border-base-200 p-3">
          <p className="mb-2 text-xs font-medium opacity-70">
            {t("compose.fromGallery", { count: galleryPicks.length })}
          </p>
          {/* Thumbnails, not filename chips: a gallery pick is the same
              attachment as an upload, and "2026-08-04_20-33-…" tells the
              operator nothing about which picture they chose. */}
          <div className="flex flex-wrap gap-2">
            {galleryPicks.map((item) => (
              <div
                key={item.id}
                className="group relative h-20 w-20 overflow-hidden rounded-lg border border-base-300 bg-base-200"
              >
                <button
                  type="button"
                  className="h-full w-full"
                  aria-label={t("compose.viewMedia", { title: item.title })}
                  disabled={!isViewable(item.mediaType)}
                  onClick={() =>
                    setViewingMedia({
                      type: item.mediaType,
                      src: item.url,
                      title: item.title,
                    })
                  }
                >
                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="flex h-full w-full flex-col items-center justify-center gap-1 p-1">
                      <i
                        className={`fa-solid ${GALLERY_TYPE_ICONS[item.mediaType] || "fa-file"} text-xl opacity-50`}
                      />
                      <span className="w-full truncate px-1 text-[9px] opacity-70">
                        {item.title}
                      </span>
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn-circle btn-xs absolute end-1 top-1 border-none bg-base-100/80"
                  aria-label={t("compose.removeItem", { title: item.title })}
                  onClick={() =>
                    setGalleryPicks((current) =>
                      current.filter((entry) => entry.id !== item.id),
                    )
                  }
                >
                  <i className="fa-solid fa-xmark text-[10px]" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {["image", "video", "document"].includes(messageType) && (
        <div className="mt-4">
          <MarkdownEditor
            value={caption}
            onChange={setCaption}
            label={t("quickTemplates.caption")}
            placeholder={t("compose.captionPlaceholder")}
            rows={3}
            platform="whatsapp"
          />
        </div>
      )}

      {messageType === "audio" && targetType !== "status" && (
        <div className="form-control mt-4">
          <label className="label flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border bg-base-100 p-3 sm:w-fit">
            <span className="flex items-center gap-2">
              <i className="fa-solid fa-microphone" aria-hidden="true" />
              {t("compose.sendAsVoiceNote")}
            </span>
            <input
              type="checkbox"
              className="toggle toggle-success"
              checked={ptt}
              onChange={(event) => setPtt(event.target.checked)}
            />
          </label>
        </div>
      )}

      {/* A status update is a broadcast, not a chat, and WhatsApp has no voice
          note on it — so the toggle above is replaced by the reason it is
          missing rather than silently disappearing. */}
      {messageType === "audio" && targetType === "status" && (
        <div className="alert alert-warning mt-4">
          <i className="fa-solid fa-microphone" />
          <div>
            <span className="font-semibold">
              {t("compose.statusAudioTitle")}
            </span>{" "}
            <span>{t("compose.statusAudioHint")}</span>
          </div>
        </div>
      )}
    </div>
  );
}
