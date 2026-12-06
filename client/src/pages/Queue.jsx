import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import {
  CLICKABLE_ROW_CLASS,
  rowClickProps,
} from "../components/DetailsModal.jsx";
import {
  JobActionMenu,
  JobDetailActions,
  useJobActions,
} from "../components/JobActions.jsx";
import JobDetails from "../components/JobDetails.jsx";
import Pager from "../components/Pager.jsx";
import ScrollTabs from "../components/ScrollTabs.jsx";
import { api } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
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
  pending: "badge-status-active",
  scheduled: "badge-warning",
  processing: "badge-info",
  cancelled: "badge-neutral",
};
const PAGE_SIZE = 20;
const STATS = [
  {
    key: "pending",
    icon: "fa-clock-rotate-left",
    color: "text-status-active",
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
  const detailsModal = useRef(null);
  const [details, setDetails] = useState(null);
  const [data, setData] = useState({
    jobs: [],
    stats: {},
    currentPage: 1,
    currentStatus: "all",
  });
  const [error, setError] = useState(null);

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

  function openDetails(job) {
    setDetails(job);
    detailsModal.current?.showModal();
  }

  // Cancel / reschedule / edit / recall / delete, and the dialogs they open,
  // are shared with every other surface that lists a job. See
  // `components/JobActions.jsx`.
  const { handlers, dialogs } = useJobActions({
    reload: loadQueue,
    onError: setError,
  });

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
              {data.jobs.map((job) => (
                <JobRow
                  key={job.job_id}
                  job={job}
                  onOpenDetails={() => openDetails(job)}
                  handlers={handlers(job)}
                />
              ))}
            </DataTable>
            {/* Three states, not two. An empty queue gets the invitation to
                write something; a queue that spans pages gets the pager; a
                queue that fits on one page gets neither — the wrapper used to
                render regardless, leaving a bordered empty strip under the
                table, because `Pager` correctly draws nothing for a single
                page. */}
            {data.jobs.length === 0 && (
              <div className="flex justify-center border-t border-base-200 py-4">
                <Link to="/compose" className="btn btn-primary gap-2">
                  <i className="fa-solid fa-pen-to-square" />
                  {t("queue.sendMessage")}
                </Link>
              </div>
            )}
            {/* The shared pager, on the server's own numbers. What was here
                counted rows instead: "next" appeared only when the page came
                back exactly full, so the last page of a queue whose length is a
                multiple of twenty offered a next page that does not exist, and
                there was no way to tell 40 messages from 4,000 — the response
                carries `total` and `pages` and the page threw them away. */}
            {data.jobs.length > 0 && (data.pages ?? 1) > 1 && (
              <div className="border-t border-base-200 px-4 pb-4">
                <Pager
                  page={data.currentPage ?? page}
                  pageCount={Math.max(data.pages ?? 1, 1)}
                  total={data.total ?? data.jobs.length}
                  from={((data.currentPage ?? page) - 1) * PAGE_SIZE + 1}
                  to={
                    ((data.currentPage ?? page) - 1) * PAGE_SIZE +
                    data.jobs.length
                  }
                  onChange={setPage}
                />
              </div>
            )}
          </div>
        </div>

        {dialogs}

        <JobDetails
          modalRef={detailsModal}
          job={details}
          actions={
            details && (
              <JobDetailActions
                job={details}
                handlers={handlers(details)}
                onDone={() => detailsModal.current?.close()}
              />
            )
          }
        />
      </div>
    </DashboardLayout>
  );
}

function JobRow({ job, onOpenDetails, handlers }) {
  const { t } = useTranslation();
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
        {/* Not `font-mono`: this column holds a person's or a group's name
            now, and a monospace face is what an identifier column looks like. */}
        <td className="max-w-[160px] sm:max-w-[200px] truncate text-sm">
          <div className="flex flex-col gap-1">
            <span className="flex items-center gap-1.5 truncate">
              <i
                className={`fa-brands ${job.platform === "telegram" ? "fa-telegram text-info" : "fa-whatsapp text-success"} text-xs shrink-0`}
                title={job.platform === "telegram" ? "Telegram" : "WhatsApp"}
              />
              {identity.primary || t(identity.fallbackKey)}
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
          <JobActionMenu job={job} handlers={handlers} />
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
