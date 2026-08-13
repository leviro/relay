import { toDateTimeLocalValue } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import InteractiveBuilder from "./InteractiveBuilder.jsx";
import { isQueued } from "./JobActions.jsx";
import MarkdownEditor from "./MarkdownEditor.jsx";
import MessagePreview, {
  PreviewFrame,
  PreviewPlatformToggle,
} from "./MessagePreview.jsx";
import ModalBackdrop from "./ModalBackdrop.jsx";
import ScrollTabs from "./ScrollTabs.jsx";

/** Types whose payload the builder owns rather than a text box. */
const INTERACTIVE_TYPES = ["poll", "buttons", "list"];

/** Types that carry files. */
const MEDIA_TYPES = ["image", "video", "audio", "document", "album"];

/** The glyph each type wears, matching the compose page's strip. */
const TYPE_ICONS = {
  text: "fa-align-left",
  image: "fa-image",
  video: "fa-video",
  audio: "fa-microphone",
  document: "fa-file-lines",
  album: "fa-images",
  poll: "fa-chart-simple",
  buttons: "fa-hand-pointer",
  list: "fa-list-ul",
};

/** What each type will accept from the file picker. */
const ACCEPTS = {
  image: "image/*",
  album: "image/*,video/*",
  video: "video/*",
  audio: "audio/*",
  document: "*/*",
};

/**
 * Attach a replacement file, or keep the one the message already has.
 *
 * The distinction is the whole reason this is not a bare file picker: the
 * message's own file lives on the server, and picking nothing means "leave it
 * alone" rather than "send this with no picture". Saying so is what stops an
 * operator clearing the caption field's neighbour by accident.
 *
 * @param {object} props
 * @param {string} props.messageType
 * @param {File[]} props.files
 * @param {(files: File[]) => void} props.onFilesChange
 * @param {boolean} props.hasStoredMedia
 */
function EditMediaField({ messageType, files, onFilesChange, hasStoredMedia }) {
  const { t } = useTranslation();
  const multiple = messageType === "album";

  return (
    <div className="form-control">
      <label htmlFor="edit-media" className="label py-1 text-sm">
        <span>{t("queue.editMedia")}</span>
      </label>
      <input
        autoComplete="off"
        id="edit-media"
        type="file"
        multiple={multiple}
        accept={ACCEPTS[messageType] ?? "*/*"}
        className="file-input file-input-bordered w-full"
        onChange={(event) =>
          onFilesChange(Array.from(event.target.files ?? []))
        }
      />
      <p className="mt-1 text-xs text-base-content/55">
        {files.length > 0
          ? t("queue.editMediaReplacing", { count: files.length })
          : hasStoredMedia
            ? t("queue.editMediaKeeping")
            : t("queue.editMediaRequired")}
      </p>
      {files.length > 0 && (
        <button
          type="button"
          className="btn btn-ghost btn-xs mt-1 self-start gap-1"
          onClick={() => onFilesChange([])}
        >
          <i className="fa-solid fa-arrow-rotate-left" />
          {t("queue.editMediaUndo")}
        </button>
      )}
    </div>
  );
}

/**
 * "Change something about this message before it goes" — the text and the
 * send time, in one place.
 *
 * They were two menu entries opening two dialogs, and that is one decision
 * presented as two: an operator who spotted a typo *and* wanted the message an
 * hour later had to do it twice, and the second dialog had no idea the first
 * had happened. Which halves appear depends on what the message accepts, and
 * neither is ever shown doing nothing:
 *
 * - **The editor** is absent when the message cannot be rewritten — a Telegram
 *   send, or a type WhatsApp refuses to edit, or a delivered message past the
 *   fifteen-minute window. `revision.canEdit` is the server's verdict.
 * - **The time** is absent once the message has gone. There is nothing left to
 *   move.
 *
 * So the dialog can hold either half alone, and it is worth opening for
 * either. `JobActions.jsx` owns the state and the submit; this is the markup.
 *
 * @param {object} props
 * @param {import("react").RefObject<HTMLDialogElement>} props.modalRef
 * @param {object|null} props.job the job being edited
 * @param {string} props.text
 * @param {(value: string) => void} props.onTextChange
 * @param {object|null} props.interactive the poll/buttons payload, when that
 *   is what this message is
 * @param {(value: object) => void} props.onInteractiveChange
 * @param {string} props.schedule a `datetime-local` value
 * @param {(value: string) => void} props.onScheduleChange
 * @param {string} props.previewPlatform
 * @param {(value: string) => void} props.onPreviewPlatformChange
 * @param {() => void} props.onSubmit
 */
export default function JobEditDialog({
  modalRef,
  job,
  text,
  onTextChange,
  interactive,
  onInteractiveChange,
  messageType,
  onMessageTypeChange,
  files,
  onFilesChange,
  schedule,
  onScheduleChange,
  previewPlatform,
  onPreviewPlatformChange,
  onSubmit,
}) {
  const { t } = useTranslation();
  const retypable = Boolean(job?.revision?.canRetype);
  const allowedTypes = job?.revision?.allowedTypes ?? [];
  // The shape the *edited* message will have, which is not necessarily the one
  // it has now — picking "Poll" has to swap the text box for the builder
  // before anything is saved.
  const interactiveNow = INTERACTIVE_TYPES.includes(messageType);
  const mediaNow = MEDIA_TYPES.includes(messageType);
  const editable = Boolean(job?.revision?.canEdit) || retypable;
  const movable = isQueued(job);

  return (
    <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
      <div className="modal-box max-w-4xl">
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <i className="fa-solid fa-pen text-primary" />
          {t("queue.editMessage")}
        </h3>
        <p className="mt-1 text-sm text-base-content/70">
          {job?.revision?.queued
            ? t("queue.editQueuedHint")
            : t("queue.editSentHint")}
        </p>

        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="min-w-0 space-y-4">
            {/* Nothing has been sent yet, so the message can become anything
                this destination accepts — the list is the server's
                (`revision.allowedTypes`), not a copy of the rules kept here.
                A delivered message gets no strip at all: WhatsApp's edit
                replaces body text on a phone, and there is no operation that
                turns a delivered photo into a video. */}
            {retypable && (
              <div>
                <span className="label py-1 text-sm">
                  {t("queue.editType")}
                </span>
                <ScrollTabs
                  ariaLabel={t("queue.editType")}
                  size="sm"
                  value={messageType}
                  onChange={onMessageTypeChange}
                  items={allowedTypes.map((value) => ({
                    value,
                    label: t(`messageType.${value}`, { defaultValue: value }),
                    icon: TYPE_ICONS[value],
                  }))}
                />
              </div>
            )}

            {editable &&
              (interactiveNow ? (
                <InteractiveBuilder
                  type={messageType}
                  value={interactive ?? {}}
                  onChange={onInteractiveChange}
                />
              ) : (
                <MarkdownEditor
                  value={text}
                  onChange={onTextChange}
                  rows={5}
                  platform="whatsapp"
                  label={
                    mediaNow ? t("queue.editCaption") : t("queue.editLabel")
                  }
                />
              ))}

            {editable && mediaNow && (
              <EditMediaField
                messageType={messageType}
                files={files}
                onFilesChange={onFilesChange}
                hasStoredMedia={Boolean(job?.media_path || job?.mediaPath)}
              />
            )}

            {movable && (
              <div className="form-control">
                <label htmlFor="edit-schedule-time" className="label">
                  <span>{t("queue.newScheduleTime")}</span>
                </label>
                <input
                  autoComplete="off"
                  id="edit-schedule-time"
                  type="datetime-local"
                  className="input w-full"
                  value={schedule}
                  min={toDateTimeLocalValue(new Date())}
                  onChange={(event) => onScheduleChange(event.target.value)}
                />
              </div>
            )}
          </div>

          {/* The same preview the compose page shows, so "what will this look
              like after the edit" is answered here rather than after the
              message has gone. Nothing to preview when the body cannot be
              rewritten, so the column goes with the editor. */}
          {editable && (
            <div className="hidden lg:flex lg:flex-col lg:gap-2">
              <div className="flex justify-end">
                <PreviewPlatformToggle
                  value={previewPlatform}
                  onChange={onPreviewPlatformChange}
                />
              </div>
              <div className="h-80">
                <PreviewFrame
                  platform={previewPlatform}
                  title={job?.recipient_name || t("common.unknown")}
                >
                  <MessagePreview
                    platform={previewPlatform}
                    type={job?.type || "text"}
                    text={text}
                    caption={text}
                    interactive={interactive}
                  />
                </PreviewFrame>
              </div>
            </div>
          )}
        </div>

        <div className="modal-action">
          <button
            type="button"
            className="btn"
            onClick={() => modalRef.current?.close()}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="btn btn-primary gap-2"
            onClick={onSubmit}
          >
            <i className="fa-solid fa-check" />
            {t("common.save")}
          </button>
        </div>
      </div>
      <ModalBackdrop modalRef={modalRef} label={t("queue.closeEdit")} />
    </dialog>
  );
}
