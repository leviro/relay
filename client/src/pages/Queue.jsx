import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ActionMenu from "../components/ActionMenu.jsx";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import ToastHost, { useToast } from "../components/Toast.jsx";
import { api } from "../lib/api.js";
import {
  formatDateTime,
  parseDate,
  toDateTimeLocalValue,
} from "../lib/date.js";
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
  { key: "all", label: "All", icon: "fa-layer-group" },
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
    label: "Pending",
    icon: "fa-clock-rotate-left",
    color: "text-primary",
  },
  {
    key: "processing",
    label: "Processing",
    icon: "fa-spinner",
    color: "text-warning",
  },
  {
    key: "completed",
    label: "Completed",
    icon: "fa-circle-check",
    color: "text-success",
  },
  {
    key: "failed",
    label: "Failed",
    icon: "fa-circle-xmark",
    color: "text-error",
  },
];

export default function Queue() {
  const [searchParams, setSearchParams] = useSearchParams();
  const modal = useRef(null);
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
  const { toasts, notify, dismiss } = useToast();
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
        throw new Error(result.error || "Failed to load queue");
      setData(result.data);
      setError(null);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [page, status, platform]);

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
      if (!result.success) throw new Error(result.error || "Request failed");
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

  function openReschedule(job) {
    setSelectedJobId(job.job_id);
    setSelectedPlatform(job.platform || "whatsapp");
    setRescheduleDate(toDateTimeLocalValue(new Date()));
    modal.current?.showModal();
  }

  function submitReschedule() {
    if (!rescheduleDate) {
      notify("Please select a date and time", "error");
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
      "Job rescheduled successfully",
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
              Message Queue
            </h1>
            <p className="text-base-content/60 mt-1">
              Manage and monitor your message jobs
            </p>
          </div>
          <Link
            to="/compose"
            className="btn btn-primary gap-2 w-full sm:w-auto"
          >
            <i className="fa-solid fa-plus" />
            Compose New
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
              <div className="stat-title text-xs">{stat.label}</div>
              <div className={`stat-value ${stat.color} text-2xl`}>
                {data.stats[stat.key] || 0}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2 mb-3">
          {FILTERS.map((filter) => (
            <button
              type="button"
              key={filter}
              className={`btn btn-sm gap-2 ${status === filter ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setFilter(filter)}
            >
              <i className={`fa-solid ${FILTER_ICONS[filter]}`} />
              {filter[0].toUpperCase() + filter.slice(1)}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2 mb-6">
          {PLATFORM_FILTERS.map((entry) => (
            <button
              type="button"
              key={entry.key}
              className={`btn btn-xs gap-1.5 ${platform === entry.key ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setPlatformFilter(entry.key)}
            >
              <i
                className={`${entry.brand ? "fa-brands" : "fa-solid"} ${entry.icon}`}
              />
              {entry.label}
            </button>
          ))}
        </div>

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
                { label: "Job ID", className: "hidden md:table-cell" },
                "To",
                "Type",
                { label: "Source", className: "hidden lg:table-cell" },
                "Status",
                { label: "Attempts", className: "hidden lg:table-cell" },
                { label: "Created", className: "hidden md:table-cell" },
                { label: "Actions", className: "text-right" },
              ]}
              empty={data.jobs.length === 0}
              emptyIcon="fa-list-check"
              emptyText="No messages in queue"
              containerClassName="flex-1 overflow-x-auto px-2 sm:px-6"
              tableClassName="table table-zebra w-full"
            >
              {data.jobs.map((job) => {
                const isTelegram = job.platform === "telegram";
                return (
                  <JobRow
                    key={job.job_id}
                    job={job}
                    onCancel={() =>
                      confirmMutation({
                        title: job.recurrence
                          ? "Cancel recurring series?"
                          : "Cancel queued message?",
                        message: job.recurrence
                          ? "This occurrence and all future deliveries in the recurring series will stop."
                          : "This message will be removed from the delivery queue.",
                        confirmLabel: "Cancel message",
                        path: isTelegram
                          ? `/telegram/messages/${job.job_id}/cancel`
                          : `/queue/${job.job_id}/cancel`,
                        options: { method: "POST" },
                        successMessage: "Job cancelled successfully",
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
                              title: "Delete queue record?",
                              message:
                                "This job and its stored delivery details will be permanently deleted.",
                              confirmLabel: "Delete job",
                              path: `/queue/${job.job_id}`,
                              options: { method: "DELETE" },
                              successMessage: "Job deleted successfully",
                            })
                    }
                    onStatusDelete={() =>
                      confirmMutation({
                        title: "Delete WhatsApp status?",
                        message:
                          "The status will be removed from WhatsApp for every viewer.",
                        confirmLabel: "Delete status",
                        path: `/queue/${job.job_id}/status`,
                        options: { method: "DELETE" },
                        successMessage:
                          "Status deleted from WhatsApp successfully",
                      })
                    }
                    onReschedule={() => openReschedule(job)}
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
                      Previous
                    </button>
                  )}
                  <button type="button" className="join-item btn btn-disabled">
                    Page {data.currentPage}
                  </button>
                  {data.jobs.length === PAGE_SIZE && (
                    <button
                      type="button"
                      className="join-item btn"
                      onClick={() => setPage(data.currentPage + 1)}
                    >
                      Next
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex justify-center border-t border-base-200 py-4">
                <Link to="/compose" className="btn btn-primary gap-2">
                  <i className="fa-solid fa-pen-to-square" />
                  Send a message
                </Link>
              </div>
            )}
          </div>
        </div>

        <dialog ref={modal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box">
            <h3 className="font-bold text-lg flex items-center gap-2">
              <i className="fa-solid fa-calendar-pen text-primary" />
              Reschedule Message
            </h3>
            <div className="form-control mt-4">
              <label htmlFor="new-schedule-time" className="label">
                <span>New Schedule Time</span>
              </label>
              <input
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
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary gap-2"
                onClick={submitReschedule}
              >
                <i className="fa-solid fa-check" />
                Reschedule
              </button>
            </div>
          </div>
          <ModalBackdrop modalRef={modal} label="Close reschedule dialog" />
        </dialog>

        <ToastHost toasts={toasts} onDismiss={dismiss} />
      </div>
    </DashboardLayout>
  );
}

function JobRow({
  job,
  onCancel,
  onDelete,
  onStatusDelete,
  onReschedule,
  showStatusDelete,
}) {
  return (
    <>
      <tr className="hover">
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
              {job.recipient_name || "Unknown"}
            </span>
            <span className="text-xs text-base-content/60">
              {job.recipient_phone}
            </span>
          </div>
        </td>
        <td>
          <div className="flex flex-col items-start gap-1">
            <span className="badge badge-outline gap-1">
              <i className={`fa-solid ${TYPE_ICONS[job.type] || "fa-file"}`} />
              {job.type}
            </span>
            {job.recurrence && (
              <span className="badge badge-primary badge-sm gap-1 capitalize">
                <i className="fa-solid fa-repeat" />
                {job.recurrence}
              </span>
            )}
          </div>
        </td>
        <td className="hidden lg:table-cell">
          {job.source === "api" ? (
            <span className="badge badge-info badge-sm gap-1">
              <i className="fa-solid fa-code" /> API
            </span>
          ) : (
            <span className="badge badge-ghost badge-sm gap-1">
              <i className="fa-solid fa-desktop" /> Dashboard
            </span>
          )}
        </td>
        <td>
          <div className="flex items-center gap-2">
            <span className={`badge gap-1 ${STATUS_CLASSES[job.status] || ""}`}>
              {job.status}
            </span>
            {job.status_deleted && (
              <span
                className="badge badge-warning gap-1"
                title="Status deleted from WhatsApp"
              >
                <i className="fa-solid fa-eye-slash text-xs" />
                deleted
              </span>
            )}
          </div>
        </td>
        <td className="hidden lg:table-cell">
          {job.status === "completed"
            ? `${job.attempts} attempt${job.attempts === 1 ? "" : "s"}`
            : `${job.attempts}/${job.max_attempts}`}
        </td>
        <td className="hidden md:table-cell text-sm max-w-[200px] truncate">
          {formatDateTime(job.created_at)}
        </td>
        <td className="text-right">
          <ActionMenu label={`Actions for message ${job.job_id}`}>
            {["pending", "scheduled"].includes(job.status) && (
              <>
                <li>
                  <button type="button" className="gap-2" onClick={onCancel}>
                    <i className="fa-solid fa-ban text-warning" />
                    Cancel
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="gap-2"
                    onClick={onReschedule}
                  >
                    <i className="fa-solid fa-calendar-pen text-info" />
                    Reschedule
                  </button>
                </li>
              </>
            )}
            {showStatusDelete && (
              <li>
                <button
                  type="button"
                  className="gap-2 text-warning"
                  onClick={onStatusDelete}
                >
                  <i className="fa-solid fa-eye-slash" />
                  Delete Status
                </button>
              </li>
            )}
            {onDelete && (
              <li>
                <button
                  type="button"
                  className="gap-2 text-error"
                  onClick={onDelete}
                >
                  <i className="fa-solid fa-trash" />
                  Delete
                </button>
              </li>
            )}
          </ActionMenu>
        </td>
      </tr>
      {job.last_error && (
        <tr>
          <td colSpan="8" className="text-error text-xs bg-error/10 py-2">
            <i className="fa-solid fa-triangle-exclamation mr-2" />
            Error: {job.last_error}
          </td>
        </tr>
      )}
    </>
  );
}
