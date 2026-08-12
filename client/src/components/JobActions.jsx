import { useRef, useState } from "react";
import { Link } from "react-router-dom";

import { api } from "../lib/api.js";
import { parseDate, toDateTimeLocalValue } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { isInteractiveComplete } from "../lib/interactive.js";
import ActionMenu from "./ActionMenu.jsx";
import { useAppDialog } from "./AppDialog.jsx";
import InteractiveBuilder, { emptyInteractive } from "./InteractiveBuilder.jsx";
import MarkdownEditor from "./MarkdownEditor.jsx";
import MessagePreview, {
  PreviewFrame,
  PreviewPlatformToggle,
} from "./MessagePreview.jsx";
import ModalBackdrop from "./ModalBackdrop.jsx";
import { useToast } from "./Toast.jsx";

/**
 * The verbs a queued or sent message accepts — cancel, reschedule, edit,
 * recall, delete — with the dialogs they need.
 *
 * This lives in one place because it has to be offered in more than one: the
 * Queue is not the only screen an operator lands on holding a message they want
 * to change, and the Scheduled page listing a send with no way to cancel or
 * move it is a dead end, not a simpler view. Every surface that renders a job
 * DTO can render the same menu against the same endpoints.
 *
 * Which verbs a given row gets is not decided here — the DTO's `revision` block
 * already carries the server's own verdict (`src/lib/revisionWindows.js`), so
 * the menu offers exactly what the endpoint would accept.
 */

/**
 * @param {object} options
 * @param {() => (void|Promise<void>)} options.reload re-read the list after a
 *   mutation, so the row reflects what the server now holds
 * @param {(message: string|null) => void} [options.onError] surface the failure
 *   in the page's own error slot as well as the toast
 */
export function useJobActions({ reload, onError }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { confirm } = useAppDialog();

  const rescheduleModal = useRef(null);
  const editModal = useRef(null);

  const [selectedJobId, setSelectedJobId] = useState(null);
  const [selectedPlatform, setSelectedPlatform] = useState("whatsapp");
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [editing, setEditing] = useState(null);
  const [editText, setEditText] = useState("");
  // A poll edited through a text box would silently lose its options, so the
  // dialog opens whichever editor matches the message it is editing.
  const [editInteractive, setEditInteractive] = useState(null);
  const [editPreviewPlatform, setEditPreviewPlatform] = useState("whatsapp");

  async function mutate(path, options, successMessage) {
    try {
      const response = await api(path, options);
      const result = await response.json();
      if (!result.success)
        throw new Error(result.error || t("queue.requestFailed"));
      onError?.(null);
      await reload();
      if (successMessage) notify(successMessage, "success");
    } catch (mutationError) {
      onError?.(mutationError.message);
      notify(mutationError.message, "error");
    }
  }

  async function confirmMutation({
    title,
    message,
    confirmLabel,
    path,
    options,
    successMessage,
  }) {
    const accepted = await confirm({
      title,
      message,
      confirmLabel,
      tone: "danger",
    });
    if (accepted) await mutate(path, options, successMessage);
  }

  function openReschedule(job) {
    setSelectedJobId(job.job_id);
    setSelectedPlatform(job.platform || "whatsapp");
    // Seeded with the time it is already set to, not with "now": the operator
    // is nudging a date, not inventing one.
    setRescheduleDate(
      toDateTimeLocalValue(parseDate(job.schedule_at) || new Date()),
    );
    rescheduleModal.current?.showModal();
  }

  function submitReschedule() {
    if (!rescheduleDate) {
      notify(t("queue.pickDateTime"), "error");
      return;
    }
    rescheduleModal.current?.close();
    const path =
      selectedPlatform === "telegram"
        ? `/telegram/messages/${selectedJobId}/reschedule`
        : `/queue/${selectedJobId}/reschedule`;
    mutate(
      path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scheduleAt: parseDate(rescheduleDate)?.toISOString(),
        }),
      },
      t("queue.rescheduled"),
    );
  }

  function openEdit(job) {
    setEditing(job);
    setEditPreviewPlatform(
      job.platform === "telegram" ? "telegram" : "whatsapp",
    );

    if (job.revision?.editKind === "interactive") {
      // `interactive` is the stored, already-normalized payload; falling back
      // to an empty one keeps the builder usable for a row written before the
      // field existed rather than rendering a blank form with no structure.
      setEditInteractive(job.interactive || emptyInteractive(job.type));
      setEditText("");
    } else {
      // The body lives in `text` for a text message and in `caption` for media
      // — whichever one the send path will actually use is the one to show.
      setEditInteractive(null);
      setEditText((job.type === "text" ? job.text : job.caption) || "");
    }
    editModal.current?.showModal();
  }

  function submitEdit() {
    const job = editing;
    const interactiveEdit = job?.revision?.editKind === "interactive";

    if (interactiveEdit) {
      if (!isInteractiveComplete(job.type, editInteractive)) {
        notify(t("queue.editIncomplete"), "error");
        return;
      }
    } else if (!editText.trim()) {
      notify(t("queue.editEmpty"), "error");
      return;
    }

    editModal.current?.close();
    mutate(
      `/queue/${job.job_id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          interactiveEdit
            ? { interactive: editInteractive }
            : job.type === "text"
              ? { text: editText }
              : { caption: editText },
        ),
      },
      job.revision?.queued ? t("queue.editedQueued") : t("queue.editedSent"),
    );
  }

  /**
   * A status update can be removed from the operator's own story for 24 hours;
   * after that WhatsApp accepts the request and does nothing.
   */
  function canDeleteStatus(job) {
    return (
      job.jid === "status@broadcast" &&
      job.hasMessageKey &&
      job.status === "completed" &&
      !job.status_deleted &&
      (parseDate(job.created_at)
        ? (Date.now() - parseDate(job.created_at).getTime()) / 36e5
        : Number.POSITIVE_INFINITY) <= 24
    );
  }

  /**
   * The callbacks for one row, wired to that row's own endpoints.
   *
   * @param {object} job a job DTO
   * @param {{allowDelete?: boolean}} [options] `allowDelete` is off where the
   *   list has no place to put a destructive verb (the schedule overview)
   */
  function handlers(job, { allowDelete = true } = {}) {
    const isTelegram = job.platform === "telegram";
    return {
      onCancel: () =>
        confirmMutation({
          title: job.recurrence
            ? t("queue.cancelSeriesTitle")
            : t("queue.cancelTitle"),
          message: job.recurrence
            ? t("queue.cancelSeriesBody")
            : t("queue.cancelBody"),
          confirmLabel: t("queue.cancelConfirm"),
          path: isTelegram
            ? `/telegram/messages/${job.job_id}/cancel`
            : `/queue/${job.job_id}/cancel`,
          options: { method: "POST" },
          successMessage: t("queue.cancelled"),
        }),
      // Telegram has no delete-record endpoint yet (its own Messages tab
      // doesn't offer one either) — only WhatsApp jobs can be deleted here.
      onDelete:
        !allowDelete || isTelegram
          ? null
          : () =>
              confirmMutation({
                title: t("queue.deleteTitle"),
                message: t("queue.deleteBody"),
                confirmLabel: t("queue.deleteConfirm"),
                path: `/queue/${job.job_id}`,
                options: { method: "DELETE" },
                successMessage: t("queue.deleted"),
              }),
      onStatusDelete: () =>
        confirmMutation({
          title: t("queue.deleteStatusTitle"),
          message: t("queue.deleteStatusBody"),
          confirmLabel: t("queue.deleteStatusConfirm"),
          path: `/queue/${job.job_id}/status`,
          options: { method: "DELETE" },
          successMessage: t("queue.statusDeleted"),
        }),
      onReschedule: () => openReschedule(job),
      onEdit: () => openEdit(job),
      onRevoke: () =>
        confirmMutation({
          title: t("queue.revokeTitle"),
          message: t("queue.revokeBody"),
          confirmLabel: t("queue.revokeConfirm"),
          path: `/queue/${job.job_id}/message`,
          options: { method: "DELETE" },
          successMessage: t("queue.revoked"),
        }),
      showStatusDelete: canDeleteStatus(job),
    };
  }

  const dialogs = (
    <>
      <dialog
        ref={rescheduleModal}
        className="modal modal-bottom sm:modal-middle"
      >
        <div className="modal-box">
          <h3 className="font-bold text-lg flex items-center gap-2">
            <i className="fa-solid fa-calendar-pen text-primary" />
            {t("queue.rescheduleTitle")}
          </h3>
          <div className="form-control mt-4">
            <label htmlFor="new-schedule-time" className="label">
              <span>{t("queue.newScheduleTime")}</span>
            </label>
            <input
              autoComplete="off"
              id="new-schedule-time"
              type="datetime-local"
              className="input w-full"
              value={rescheduleDate}
              min={toDateTimeLocalValue(new Date())}
              onChange={(event) => setRescheduleDate(event.target.value)}
            />
          </div>
          <div className="modal-action">
            <button
              type="button"
              className="btn"
              onClick={() => rescheduleModal.current?.close()}
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="btn btn-primary gap-2"
              onClick={submitReschedule}
            >
              <i className="fa-solid fa-check" />
              {t("queue.reschedule")}
            </button>
          </div>
        </div>
        <ModalBackdrop
          modalRef={rescheduleModal}
          label={t("queue.closeReschedule")}
        />
      </dialog>

      <dialog ref={editModal} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box max-w-4xl">
          <h3 className="font-bold text-lg flex items-center gap-2">
            <i className="fa-solid fa-pen text-primary" />
            {editing?.revision?.queued
              ? t("queue.editBeforeSending")
              : t("queue.editSent")}
          </h3>
          <p className="text-sm text-base-content/70 mt-1">
            {editing?.revision?.queued
              ? t("queue.editQueuedHint")
              : t("queue.editSentHint")}
          </p>
          <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
            <div className="min-w-0">
              {editing?.revision?.editKind === "interactive" ? (
                <InteractiveBuilder
                  type={editing.type}
                  value={editInteractive ?? {}}
                  onChange={setEditInteractive}
                />
              ) : (
                <MarkdownEditor
                  value={editText}
                  onChange={setEditText}
                  rows={5}
                  platform="whatsapp"
                  label={t("queue.editLabel")}
                />
              )}
            </div>

            {/* The same preview the compose page shows, so "what will this
                look like after the edit" is answered here rather than after
                the message has gone. */}
            <div className="hidden lg:flex lg:flex-col lg:gap-2">
              <div className="flex justify-end">
                <PreviewPlatformToggle
                  value={editPreviewPlatform}
                  onChange={setEditPreviewPlatform}
                />
              </div>
              <div className="h-80">
                <PreviewFrame
                  platform={editPreviewPlatform}
                  title={editing?.recipient_name || t("common.unknown")}
                >
                  <MessagePreview
                    platform={editPreviewPlatform}
                    type={editing?.type || "text"}
                    text={editText}
                    caption={editText}
                    interactive={editInteractive}
                  />
                </PreviewFrame>
              </div>
            </div>
          </div>
          <div className="modal-action">
            <button
              type="button"
              className="btn"
              onClick={() => editModal.current?.close()}
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="btn btn-primary gap-2"
              onClick={submitEdit}
            >
              <i className="fa-solid fa-check" />
              {t("common.save")}
            </button>
          </div>
        </div>
        <ModalBackdrop modalRef={editModal} label={t("queue.closeEdit")} />
      </dialog>
    </>
  );

  return { handlers, dialogs };
}

/**
 * The row menu itself.
 *
 * @param {object} props
 * @param {object} props.job a job DTO
 * @param {object} props.handlers from {@link useJobActions}'s `handlers(job)`
 */
export function JobActionMenu({ job, handlers }) {
  const { t } = useTranslation();
  const revision = job.revision || {};
  const {
    onCancel,
    onDelete,
    onStatusDelete,
    onReschedule,
    onEdit,
    onRevoke,
    showStatusDelete,
  } = handlers;

  return (
    <ActionMenu label={t("queue.rowActions", { id: job.job_id })}>
      {/* A campaign row stands for many sends: cancelling or rescheduling
          "it" is a campaign operation, and the campaign page is where
          those verbs live and where the per-recipient state is. */}
      {job.campaign && (
        <li>
          <Link to={`/campaign/${job.campaignId}`} className="gap-2">
            <i className="fa-solid fa-bullhorn text-accent" />
            {t("queue.openCampaign")}
          </Link>
        </li>
      )}
      {!job.campaign && ["pending", "scheduled"].includes(job.status) && (
        <>
          <li>
            <button type="button" className="gap-2" onClick={onCancel}>
              <i className="fa-solid fa-ban text-warning" />
              {t("common.cancel")}
            </button>
          </li>
          <li>
            <button type="button" className="gap-2" onClick={onReschedule}>
              <i className="fa-solid fa-calendar-pen text-info" />
              {t("queue.reschedule")}
            </button>
          </li>
        </>
      )}
      {revision.canEdit && (
        <li>
          <button type="button" className="gap-2" onClick={onEdit}>
            <i className="fa-solid fa-pen text-primary" />
            {revision.queued
              ? t("queue.editBeforeSending")
              : t("queue.editSent")}
          </button>
        </li>
      )}
      {/* Shown disabled rather than omitted when there is a reason worth
          giving. A missing action leaves the operator wondering whether
          the app is broken; "polls can't be edited after sending" is an
          answer. Rows with no reason at all (a failed job) still show
          nothing. */}
      {!revision.canEdit && revision.editBlockedReason && (
        <li className="menu-disabled">
          <span
            className="gap-2"
            title={t(`queue.editBlocked.${revision.editBlockedReason}`)}
          >
            <i className="fa-solid fa-pen-slash" />
            {t(`queue.editBlocked.${revision.editBlockedReason}`)}
          </span>
        </li>
      )}
      {revision.canRevoke && (
        <li>
          <button
            type="button"
            className="gap-2 text-warning"
            onClick={onRevoke}
          >
            <i className="fa-solid fa-rotate-left" />
            {t("queue.revoke")}
          </button>
        </li>
      )}
      {showStatusDelete && (
        <li>
          <button
            type="button"
            className="gap-2 text-warning"
            onClick={onStatusDelete}
          >
            <i className="fa-solid fa-eye-slash" />
            {t("queue.deleteStatus")}
          </button>
        </li>
      )}
      {onDelete && !job.campaign && (
        <li>
          <button type="button" className="gap-2 text-error" onClick={onDelete}>
            <i className="fa-solid fa-trash" />
            {t("common.delete")}
          </button>
        </li>
      )}
    </ActionMenu>
  );
}

/**
 * The same verbs as buttons, for the details dialog.
 *
 * A dropdown is right in a table row, where a column of menus would be most of
 * the table. It is wrong in a dialog the operator opened *to act on this one
 * message*: burying cancel behind a second click there is a menu guarding a
 * menu. Same handlers, same `revision` verdict from the server, different
 * shape.
 *
 * The calendar is why this exists at all — its day cards have no row menu, so
 * before this a scheduled message could be read from the calendar and changed
 * only somewhere else.
 *
 * @param {object} props
 * @param {object} props.job a job DTO
 * @param {object} props.handlers from {@link useJobActions}'s `handlers(job)`
 * @param {() => void} [props.onDone] close the dialog before the verb runs —
 *   every one of these opens a confirmation or an editor of its own, and two
 *   stacked dialogs is one too many
 */
export function JobDetailActions({ job, handlers, onDone }) {
  const { t } = useTranslation();
  const revision = job?.revision || {};
  const queued = ["pending", "scheduled"].includes(job?.status);
  const run = (action) => () => {
    onDone?.();
    action();
  };

  if (!job || job.campaign) return null;

  const buttons = [];
  if (queued) {
    buttons.push(
      <button
        key="reschedule"
        type="button"
        className="btn btn-sm btn-outline gap-2"
        onClick={run(handlers.onReschedule)}
      >
        <i className="fa-solid fa-calendar-pen text-info" />
        {t("queue.reschedule")}
      </button>,
    );
  }
  if (revision.canEdit) {
    buttons.push(
      <button
        key="edit"
        type="button"
        className="btn btn-sm btn-outline gap-2"
        onClick={run(handlers.onEdit)}
      >
        <i className="fa-solid fa-pen text-primary" />
        {revision.queued ? t("queue.editBeforeSending") : t("queue.editSent")}
      </button>,
    );
  }
  if (revision.canRevoke) {
    buttons.push(
      <button
        key="revoke"
        type="button"
        className="btn btn-sm btn-outline btn-warning gap-2"
        onClick={run(handlers.onRevoke)}
      >
        <i className="fa-solid fa-rotate-left" />
        {t("queue.revoke")}
      </button>,
    );
  }
  if (queued) {
    buttons.push(
      <button
        key="cancel"
        type="button"
        className="btn btn-sm btn-outline btn-warning gap-2"
        onClick={run(handlers.onCancel)}
      >
        <i className="fa-solid fa-ban" />
        {t("common.cancel")}
      </button>,
    );
  }
  if (handlers.showStatusDelete) {
    buttons.push(
      <button
        key="status"
        type="button"
        className="btn btn-sm btn-outline btn-warning gap-2"
        onClick={run(handlers.onStatusDelete)}
      >
        <i className="fa-solid fa-eye-slash" />
        {t("queue.deleteStatus")}
      </button>,
    );
  }
  if (handlers.onDelete) {
    buttons.push(
      <button
        key="delete"
        type="button"
        className="btn btn-sm btn-outline btn-error gap-2"
        onClick={run(handlers.onDelete)}
      >
        <i className="fa-solid fa-trash" />
        {t("common.delete")}
      </button>,
    );
  }

  if (buttons.length === 0) return null;
  // `me-auto`: the verbs sit at the start of the action row and Close stays
  // where it always is, at the end — so the destructive one is never where the
  // dismissive one was a moment ago.
  return <div className="me-auto flex flex-wrap gap-2">{buttons}</div>;
}

export default useJobActions;
