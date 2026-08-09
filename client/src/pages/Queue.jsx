import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ActionMenu from "../components/ActionMenu.jsx";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import {
  CLICKABLE_ROW_CLASS,
  rowClickProps,
} from "../components/DetailsModal.jsx";
import InteractiveBuilder, {
  emptyInteractive,
} from "../components/InteractiveBuilder.jsx";
import JobDetails from "../components/JobDetails.jsx";
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import MessagePreview, {
  PreviewFrame,
  PreviewPlatformToggle,
} from "../components/MessagePreview.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import ScrollTabs from "../components/ScrollTabs.jsx";
import { useToast } from "../components/Toast.jsx";
import { api } from "../lib/api.js";
import {
  formatCount,
  formatDateTime,
  parseDate,
  toDateTimeLocalValue,
} from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { isInteractiveComplete } from "../lib/interactive.js";
import { recipientIdentity } from "../lib/recipientIdentity.js";
import socket from "../lib/socket.js";

const FILTERS = [
  "all",
  "pending",
  "scheduled",
  "processing",
  "completed",
  "failed",
];
const PLATFORM_FILTERS = [
  { key: "all", labelKey: "common.all", icon: "fa-layer-group" },
  // Product names are not translated — an Arabic operator looks for
  // "WhatsApp", the same word the app itself shows.
  { key: "whatsapp", label: "WhatsApp", icon: "fa-whatsapp", brand: true },
  { key: "telegram", label: "Telegram", icon: "fa-telegram", brand: true },
];
const FILTER_ICONS = {
  all: "fa-list",
  pending: "fa-clock",
  scheduled: "fa-calendar-check",
  processing: "fa-spinner",
  completed: "fa-check",
  failed: "fa-xmark",
};
const TYPE_ICONS = {
  text: "fa-message",
  image: "fa-image",
  video: "fa-video",
  audio: "fa-music",
};
const STATUS_CLASSES = {
  completed: "badge-success",
  failed: "badge-error",
  pending: "badge-primary",
  scheduled: "badge-warning",
  processing: "badge-info",
  cancelled: "badge-neutral",
};
const PAGE_SIZE = 20;
const STATS = [
  {
    key: "pending",
    icon: "fa-clock-rotate-left",
    color: "text-primary",
  },
  {
    key: "processing",
    icon: "fa-spinner",
    color: "text-warning",
  },
  {
    key: "completed",
    icon: "fa-circle-check",
    color: "text-success",
  },
  {
    key: "failed",
    icon: "fa-circle-xmark",
    color: "text-error",
  },
];

export default function Queue() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const modal = useRef(null);
  const editModal = useRef(null);
  const detailsModal = useRef(null);
  const [details, setDetails] = useState(null);
  const [editing, setEditing] = useState(null);
  const [editText, setEditText] = useState("");
  // A poll edited through a text box would silently lose its options, so the
  // dialog opens whichever editor matches the message it is editing.
  const [editInteractive, setEditInteractive] = useState(null);
  const [editPreviewPlatform, setEditPreviewPlatform] = useState("whatsapp");
  const [data, setData] = useState({
    jobs: [],
    stats: {},
    currentPage: 1,
    currentStatus: "all",
  });
  const [error, setError] = useState(null);
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [selectedPlatform, setSelectedPlatform] = useState("whatsapp");
  const [rescheduleDate, setRescheduleDate] = useState("");
  const { notify } = useToast();
  const { confirm } = useAppDialog();

  const status = searchParams.get("status") || "all";
  const platform = searchParams.get("platform") || "all";
  const page = Number(searchParams.get("page") || 1);

  const loadQueue = useCallback(async () => {
    try {
      const query = new URLSearchParams({ page: String(page) });
      if (status !== "all") query.set("status", status);
      if (platform !== "all") query.set("platform", platform);
      const response = await api(`/queue?${query}`);
      const result = await response.json();
      if (!result.success)
        throw new Error(result.error || t("queue.loadFailed"));
      setData(result.data);
      setError(null);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [page, status, platform, t]);

  useEffect(() => {
    loadQueue();
    const refresh = () => loadQueue();
    socket.connect();
    socket.on("wa:job:completed", refresh);
    socket.on("wa:job:failed", refresh);
    socket.on("tg:job:completed", refresh);
    socket.on("tg:job:failed", refresh);
    return () => {
      socket.off("wa:job:completed", refresh);
      socket.off("wa:job:failed", refresh);
      socket.off("tg:job:completed", refresh);
      socket.off("tg:job:failed", refresh);
    };
  }, [loadQueue]);

  function setFilter(nextStatus) {
    const params = {};
    if (nextStatus !== "all") params.status = nextStatus;
    if (platform !== "all") params.platform = platform;
    setSearchParams(params);
  }

  function setPlatformFilter(nextPlatform) {
    const params = {};
    if (status !== "all") params.status = status;
    if (nextPlatform !== "all") params.platform = nextPlatform;
    setSearchParams(params);
  }

  function setPage(nextPage) {
    const params = {};
    if (status !== "all") params.status = status;
    if (platform !== "all") params.platform = platform;
    if (nextPage > 1) params.page = String(nextPage);
    setSearchParams(params);
  }

  async function mutate(path, options, successMessage) {
    try {
      const response = await api(path, options);
      const result = await response.json();
      if (!result.success)
        throw new Error(result.error || t("queue.requestFailed"));
      setError(null);
      await loadQueue();
      if (successMessage) notify(successMessage, "success");
    } catch (mutationError) {
      setError(mutationError.message);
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

  function openDetails(job) {
    setDetails(job);
    detailsModal.current?.showModal();
  }

  function openReschedule(job) {
    setSelectedJobId(job.job_id);
    setSelectedPlatform(job.platform || "whatsapp");
    setRescheduleDate(toDateTimeLocalValue(new Date()));
    modal.current?.showModal();
  }

  function submitReschedule() {
    if (!rescheduleDate) {
      notify(t("queue.pickDateTime"), "error");
      return;
    }
    modal.current?.close();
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
    setEditPreviewPlatform("whatsapp");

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

  return (
    <DashboardLayout>
      <div className="flex w-full flex-1 flex-col py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:mb-8 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-list-check text-primary" />
              {t("queue.title")}
            </h1>
            <p className="text-base-content/60 mt-1">{t("queue.subtitle")}</p>
          </div>
          <Link
            to="/compose"
            className="btn btn-primary gap-2 w-full sm:w-auto"
          >
            <i className="fa-solid fa-plus" />
            {t("queue.composeNew")}
          </Link>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 md:mb-8 md:grid-cols-4">
          {STATS.map((stat) => (
            <div
              key={stat.key}
              className="stat rounded-box bg-base-100 p-3 shadow-md sm:p-4"
            >
              <div className={`stat-figure ${stat.color}`}>
                <i className={`fa-solid ${stat.icon} text-2xl`} />
              </div>
              <div className="stat-title text-xs">
                {t(`jobStatus.${stat.key}`)}
              </div>
              <div className={`stat-value ${stat.color} text-2xl`}>
                {formatCount(data.stats[stat.key] || 0)}
              </div>
            </div>
          ))}
        </div>

        {/* Six statuses wrapped onto three lines on a phone and pushed the
            table they filter off the screen. One scrolling row instead. */}
        <ScrollTabs
          ariaLabel={t("queue.filterByStatus")}
          size="sm"
          className="mb-2"
          value={status}
          onChange={setFilter}
          items={FILTERS.map((filter) => ({
            value: filter,
            icon: `${FILTER_ICONS[filter]}`,
            label:
              filter === "all" ? t("common.all") : t(`jobStatus.${filter}`),
          }))}
        />

        <ScrollTabs
          ariaLabel={t("queue.filterByPlatform")}
          size="xs"
          className="mb-4"
          value={platform}
          onChange={setPlatformFilter}
          items={PLATFORM_FILTERS.map((entry) => ({
            value: entry.key,
            icon: entry.icon,
            brand: entry.brand,
            label: entry.label ?? t(entry.labelKey),
          }))}
        />

        {error && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setError(null)}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        )}

        <div className="card flex flex-col flex-1 bg-base-100 shadow-xl animate-fade-in-up">
          <div className="card-body flex flex-col p-0 gap-0">
            <DataTable
              columns={[
                { label: t("queue.jobId"), className: "hidden md:table-cell" },
                t("dashboard.columnTo"),
                t("common.type"),
                { label: t("queue.source"), className: "hidden lg:table-cell" },
                t("common.status"),
                {
                  label: t("queue.attempts"),
                  className: "hidden lg:table-cell",
                },
                {
                  label: t("queue.created"),
                  className: "hidden md:table-cell",
                },
                { label: t("common.actions"), className: "text-end" },
              ]}
              empty={data.jobs.length === 0}
              emptyIcon="fa-list-check"
              emptyText={t("queue.empty")}
              containerClassName="flex-1 overflow-x-auto px-2 sm:px-6"
              tableClassName="table table-zebra w-full"
            >
              {data.jobs.map((job) => {
                const isTelegram = job.platform === "telegram";
                return (
                  <JobRow
                    key={job.job_id}
                    job={job}
                    onOpenDetails={() => openDetails(job)}
                    onCancel={() =>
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
                      })
                    }
                    // Telegram has no delete-record endpoint yet (its own
                    // Messages tab doesn't offer one either) — only WhatsApp
                    // jobs can be deleted here.
                    onDelete={
                      isTelegram
                        ? null
                        : () =>
                            confirmMutation({
                              title: t("queue.deleteTitle"),
                              message: t("queue.deleteBody"),
                              confirmLabel: t("queue.deleteConfirm"),
                              path: `/queue/${job.job_id}`,
                              options: { method: "DELETE" },
                              successMessage: t("queue.deleted"),
                            })
                    }
                    onStatusDelete={() =>
                      confirmMutation({
                        title: t("queue.deleteStatusTitle"),
                        message: t("queue.deleteStatusBody"),
                        confirmLabel: t("queue.deleteStatusConfirm"),
                        path: `/queue/${job.job_id}/status`,
                        options: { method: "DELETE" },
                        successMessage: t("queue.statusDeleted"),
                      })
                    }
                    onReschedule={() => openReschedule(job)}
                    onEdit={() => openEdit(job)}
                    onRevoke={() =>
                      confirmMutation({
                        title: t("queue.revokeTitle"),
                        message: t("queue.revokeBody"),
                        confirmLabel: t("queue.revokeConfirm"),
                        path: `/queue/${job.job_id}/message`,
                        options: { method: "DELETE" },
                        successMessage: t("queue.revoked"),
                      })
                    }
                    showStatusDelete={canDeleteStatus(job)}
                  />
                );
              })}
            </DataTable>
            {data.jobs.length > 0 ? (
              <div className="flex justify-center py-4 border-t border-base-200">
                <div className="join">
                  {data.currentPage > 1 && (
                    <button
                      type="button"
                      className="join-item btn"
                      onClick={() => setPage(data.currentPage - 1)}
                    >
                      {t("common.previous")}
                    </button>
                  )}
                  <button type="button" className="join-item btn btn-disabled">
                    {t("queue.pageNumber", { page: data.currentPage })}
                  </button>
                  {data.jobs.length === PAGE_SIZE && (
                    <button
                      type="button"
                      className="join-item btn"
                      onClick={() => setPage(data.currentPage + 1)}
                    >
                      {t("common.next")}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex justify-center border-t border-base-200 py-4">
                <Link to="/compose" className="btn btn-primary gap-2">
                  <i className="fa-solid fa-pen-to-square" />
                  {t("queue.sendMessage")}
                </Link>
              </div>
            )}
          </div>
        </div>

        <dialog ref={modal} className="modal modal-bottom sm:modal-middle">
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
                className="input "
                value={rescheduleDate}
                min={toDateTimeLocalValue(new Date())}
                onChange={(event) => setRescheduleDate(event.target.value)}
              />
            </div>
            <div className="modal-action">
              <button
                type="button"
                className="btn"
                onClick={() => modal.current?.close()}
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
          <ModalBackdrop modalRef={modal} label={t("queue.closeReschedule")} />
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

        <JobDetails modalRef={detailsModal} job={details} />
      </div>
    </DashboardLayout>
  );
}

function JobRow({
  job,
  onOpenDetails,
  onCancel,
  onDelete,
  onStatusDelete,
  onReschedule,
  onEdit,
  onRevoke,
  showStatusDelete,
}) {
  const { t } = useTranslation();
  const revision = job.revision || {};
  const identity = recipientIdentity(job);

  return (
    <>
      <tr
        className={`hover ${CLICKABLE_ROW_CLASS}`}
        {...rowClickProps(onOpenDetails)}
      >
        <td className="hidden md:table-cell font-mono text-xs">
          <span className="badge badge-ghost">
            {job.job_id.substring(0, 8)}...
          </span>
        </td>
        <td className="max-w-[160px] sm:max-w-[200px] truncate font-mono text-sm">
          <div className="flex flex-col gap-1">
            <span className="flex items-center gap-1.5 truncate">
              <i
                className={`fa-brands ${job.platform === "telegram" ? "fa-telegram text-info" : "fa-whatsapp text-success"} text-xs shrink-0`}
                title={job.platform === "telegram" ? "Telegram" : "WhatsApp"}
              />
              {identity.primary || t("common.unknown")}
            </span>
            {/* A campaign row stands for many sends, so it shows how many
                rather than a recipient it does not have, and links to the
                page that owns it. */}
            {job.campaign ? (
              <Link
                to={`/campaign/${job.campaignId}`}
                className="link link-hover text-xs text-base-content/60"
              >
                <i className="fa-solid fa-bullhorn me-1" />
                {t("queue.campaignRecipients", {
                  count: job.totalRecipients,
                })}
              </Link>
            ) : (
              identity.secondary && (
                <span className="text-xs text-base-content/60" dir="ltr">
                  {identity.secondary}
                </span>
              )
            )}
          </div>
        </td>
        <td>
          <div className="flex flex-col items-start gap-1">
            <span className="badge badge-outline gap-1">
              <i className={`fa-solid ${TYPE_ICONS[job.type] || "fa-file"}`} />
              {t(`messageType.${job.type}`, { defaultValue: job.type })}
            </span>
            {job.recurrence && (
              <span className="badge badge-primary badge-sm gap-1 capitalize">
                <i className="fa-solid fa-repeat" />
                {t(`recurrence.${job.recurrence}`, {
                  defaultValue: job.recurrence,
                })}
              </span>
            )}
          </div>
        </td>
        <td className="hidden lg:table-cell">
          {job.source === "campaign" ? (
            <span className="badge badge-accent badge-sm gap-1">
              <i className="fa-solid fa-bullhorn" /> {t("nav.campaigns")}
            </span>
          ) : job.source === "api" ? (
            <span className="badge badge-info badge-sm gap-1">
              <i className="fa-solid fa-code" /> API
            </span>
          ) : (
            <span className="badge badge-ghost badge-sm gap-1">
              <i className="fa-solid fa-desktop" /> {t("nav.dashboard")}
            </span>
          )}
        </td>
        <td>
          <div className="flex items-center gap-2">
            <span className={`badge gap-1 ${STATUS_CLASSES[job.status] || ""}`}>
              {t(`jobStatus.${job.status}`, { defaultValue: job.status })}
            </span>
            {job.status_deleted && (
              <span
                className="badge badge-warning gap-1"
                title={t("queue.statusDeletedTitle")}
              >
                <i className="fa-solid fa-eye-slash text-xs" />
                {t("queue.statusDeletedBadge")}
              </span>
            )}
            {job.revoked_at && (
              <span className="badge badge-warning gap-1">
                <i className="fa-solid fa-rotate-left text-xs" />
                {t("queue.revokedBadge")}
              </span>
            )}
            {job.edited_at && !job.revoked_at && (
              <span className="badge badge-ghost gap-1">
                <i className="fa-solid fa-pen text-xs" />
                {t("queue.editedBadge")}
              </span>
            )}
          </div>
        </td>
        <td className="hidden lg:table-cell whitespace-nowrap">
          {job.status === "completed"
            ? t("queue.attemptCount", { count: job.attempts })
            : `${formatCount(job.attempts)}/${formatCount(job.max_attempts)}`}
        </td>
        <td className="hidden md:table-cell text-sm max-w-[200px] truncate whitespace-nowrap">
          {formatDateTime(job.created_at)}
        </td>
        <td className="text-end">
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
                  <button
                    type="button"
                    className="gap-2"
                    onClick={onReschedule}
                  >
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
                <button
                  type="button"
                  className="gap-2 text-error"
                  onClick={onDelete}
                >
                  <i className="fa-solid fa-trash" />
                  {t("common.delete")}
                </button>
              </li>
            )}
          </ActionMenu>
        </td>
      </tr>
      {job.last_error && (
        <tr className={CLICKABLE_ROW_CLASS} {...rowClickProps(onOpenDetails)}>
          <td colSpan="8" className="text-error text-xs bg-error/10 py-2">
            <i className="fa-solid fa-triangle-exclamation me-2" />
            {t("queue.errorPrefix")} {job.last_error}
          </td>
        </tr>
      )}
    </>
  );
}
