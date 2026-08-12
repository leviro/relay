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
  schedule,
  onScheduleChange,
  previewPlatform,
  onPreviewPlatformChange,
  onSubmit,
}) {
  const { t } = useTranslation();
  const editable = Boolean(job?.revision?.canEdit);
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
            {editable &&
              (job?.revision?.editKind === "interactive" ? (
                <InteractiveBuilder
                  type={job.type}
                  value={interactive ?? {}}
                  onChange={onInteractiveChange}
                />
              ) : (
                <MarkdownEditor
                  value={text}
                  onChange={onTextChange}
                  rows={5}
                  platform="whatsapp"
                  label={t("queue.editLabel")}
                />
              ))}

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
