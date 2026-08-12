import { useRef, useState } from "react";
import { Link } from "react-router-dom";

import { api } from "../lib/api.js";
import { parseDate, toDateTimeLocalValue } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { isInteractiveComplete } from "../lib/interactive.js";
import ActionMenu from "./ActionMenu.jsx";
import { useAppDialog } from "./AppDialog.jsx";
import { emptyInteractive } from "./InteractiveBuilder.jsx";
import JobEditDialog from "./JobEditDialog.jsx";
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

/** A message that has not left yet: the only kind whose time can be moved. */
export function isQueued(job) {
  return ["pending", "scheduled"].includes(job?.status);
}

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

  const editModal = useRef(null);

  const [editing, setEditing] = useState(null);
  const [editText, setEditText] = useState("");
  // A poll edited through a text box would silently lose its options, so the
  // dialog opens whichever editor matches the message it is editing.
  const [editInteractive, setEditInteractive] = useState(null);
  const [editSchedule, setEditSchedule] = useState("");
  const [editPreviewPlatform, setEditPreviewPlatform] = useState("whatsapp");

  /**
   * One request, then a reload. `runMutations` is the same thing for the edit
   * dialog, which can produce two.
   */
  async function mutate(path, options, successMessage) {
    return runMutations([{ path, options }], successMessage);
  }

  /**
   * A sequence of requests, then **one** reload.
   *
   * The edit dialog rewrites the body and moves the send time, and those are
   * two endpoints — the first replaces the queued job's data, the second moves
   * it. Run in order, because rescheduling a job the edit is about to replace
   * would discard the new time. Reloading between them would also make the
   * list flicker through an intermediate state that was never what the
   * operator asked for.
   *
   * @param {{path: string, options: object}[]} steps
   * @param {string} [successMessage]
   */
  async function runMutations(steps, successMessage) {
    try {
      for (const step of steps) {
        const response = await api(step.path, step.options);
        const result = await response.json();
        if (!result.success)
          throw new Error(result.error || t("queue.requestFailed"));
      }
      onError?.(null);
      await reload();
      if (successMessage) notify(successMessage, "success");
    } catch (mutationError) {
      onError?.(mutationError.message);
      notify(mutationError.message, "error");
      // Still reload: the first of two steps may well have succeeded, and a
      // list showing the pre-edit state after a half-applied change is the
      // one thing worse than the error itself.
      await reload();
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

  /**
   * Whether this job has anything for the dialog to offer.
   *
   * Two separate menu entries — "Reschedule" and "Edit before sending" — are
   * one decision presented as two, and the operator who wants to move a
   * message *and* fix a typo had to make it twice, through two dialogs, with
   * two confirmations. They are one dialog now, and this is the question of
   * whether to offer it at all: a Telegram job cannot be edited but can be
   * moved, and a delivered WhatsApp message can be edited but not moved.
   */
  function canOpenEditor(job) {
    return Boolean(job?.revision?.canEdit) || isQueued(job);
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

    // Seeded with the time it is already set to, not with "now": the operator
    // is nudging a date, not inventing one.
    setEditSchedule(
      isQueued(job)
        ? toDateTimeLocalValue(parseDate(job.schedule_at) || new Date())
        : "",
    );
    editModal.current?.showModal();
  }

  function submitEdit() {
    const job = editing;
    if (!job) return;

    const editable = Boolean(job.revision?.canEdit);
    const movable = isQueued(job);
    const interactiveEdit = job.revision?.editKind === "interactive";

    if (editable) {
      if (interactiveEdit) {
        if (!isInteractiveComplete(job.type, editInteractive)) {
          notify(t("queue.editIncomplete"), "error");
          return;
        }
      } else if (!editText.trim()) {
        notify(t("queue.editEmpty"), "error");
        return;
      }
    }
    if (movable && !editSchedule) {
      notify(t("queue.pickDateTime"), "error");
      return;
    }

    const steps = [];
    if (editable) {
      steps.push({
        path: `/queue/${job.job_id}`,
        options: {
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
      });
    }
    // Only when it actually moved. Reposting the same time would re-queue the
    // BullMQ job for no reason, and on a delivered message there is no time to
    // change at all.
    const movedTo = movable ? parseDate(editSchedule) : null;
    const originalTime = parseDate(job.schedule_at)?.getTime();
    if (movedTo && movedTo.getTime() !== originalTime) {
      steps.push({
        path:
          job.platform === "telegram"
            ? `/telegram/messages/${job.job_id}/reschedule`
            : `/queue/${job.job_id}/reschedule`,
        options: {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scheduleAt: movedTo.toISOString() }),
        },
      });
    }

    editModal.current?.close();
    if (steps.length === 0) return;
    runMutations(
      steps,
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
      onEdit: () => openEdit(job),
      canEdit: canOpenEditor(job),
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
    <JobEditDialog
      modalRef={editModal}
      job={editing}
      text={editText}
      onTextChange={setEditText}
      interactive={editInteractive}
      onInteractiveChange={setEditInteractive}
      schedule={editSchedule}
      onScheduleChange={setEditSchedule}
      previewPlatform={editPreviewPlatform}
      onPreviewPlatformChange={setEditPreviewPlatform}
      onSubmit={submitEdit}
    />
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
    onEdit,
    onRevoke,
    canEdit,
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
      {/* Edit leads, and everything that stops or removes the message is
          below the rule. Cancel used to be the first entry — so the pointer
          landed on "stop this send" on the way to "fix the typo", and the two
          sit a few pixels apart on a phone. The order also matches
          `JobDetailActions` below, which an operator reaches from the same
          rows: two lists of the same verbs in two orders is a trap of its
          own.

          One Edit entry, not two. "Reschedule" and "Edit before sending" were
          the same decision — change something about this message before it
          goes — split across two menu items and two dialogs, so fixing a typo
          *and* moving the time meant doing it twice. */}
      {!job.campaign && canEdit && (
        <li>
          <button type="button" className="gap-2" onClick={onEdit}>
            <i className="fa-solid fa-pen text-primary" />
            {t("queue.editMessage")}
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
      {(revision.canRevoke ||
        (!job.campaign && isQueued(job)) ||
        showStatusDelete ||
        (onDelete && !job.campaign)) && <div className="divider my-1" />}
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
      {!job.campaign && isQueued(job) && (
        <li>
          <button
            type="button"
            className="gap-2 text-warning"
            onClick={onCancel}
          >
            <i className="fa-solid fa-ban" />
            {t("common.cancel")}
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
  const queued = isQueued(job);
  const run = (action) => () => {
    onDone?.();
    action();
  };

  if (!job || job.campaign) return null;

  const buttons = [];
  // One button covering both, matching the row menu: the dialog behind it
  // holds the text and the send time together.
  if (handlers.canEdit) {
    buttons.push(
      <button
        key="edit"
        type="button"
        className="btn btn-sm btn-outline gap-2"
        onClick={run(handlers.onEdit)}
      >
        <i className="fa-solid fa-pen text-primary" />
        {t("queue.editMessage")}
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
