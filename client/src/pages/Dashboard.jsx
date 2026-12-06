import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import {
  CLICKABLE_ROW_CLASS,
  rowClickProps,
} from "../components/DetailsModal.jsx";
import JobDetails from "../components/JobDetails.jsx";
import WhatsAppAvatar from "../components/WhatsAppAvatar.jsx";
import useWhatsAppSession from "../hooks/useWhatsAppSession.js";
import { apiJson } from "../lib/api.js";
import { formatCount, formatDateTime, formatRelative } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { recipientLabel } from "../lib/recipientIdentity.js";

const typeIcon = {
  text: "fa-message",
  image: "fa-image",
  video: "fa-video",
  audio: "fa-music",
};

function statusBadgeClass(status) {
  return status === "connected"
    ? "badge-success"
    : status === "connecting" || status === "qr"
      ? "badge-warning"
      : "badge-error";
}

function statusIcon(status) {
  return status === "connected"
    ? "fa-circle-check"
    : status === "connecting" || status === "qr"
      ? "fa-spinner fa-spin"
      : "fa-circle-xmark";
}

function statusKey(status) {
  return status === "connected"
    ? "connection.connected"
    : status === "connecting"
      ? "connection.connecting"
      : status === "qr"
        ? "connection.waitingForScan"
        : "connection.disconnected";
}

export default function Dashboard() {
  const { t } = useTranslation();
  const [connectionState, setConnectionState] = useState({
    status: "disconnected",
  });
  const [stats, setStats] = useState({
    pending: 0,
    scheduled: 0,
    completed: 0,
    failed: 0,
  });
  const [upcoming, setUpcoming] = useState([]);
  const [error, setError] = useState(null);
  // The socket-backed session is what carries the profile picture and stays
  // live; the page payload is the first paint and the fallback.
  const session = useWhatsAppSession();
  const detailsModal = useRef(null);
  const [details, setDetails] = useState(null);

  function openDetails(job) {
    setDetails(job);
    detailsModal.current?.showModal();
  }

  const status = session.status || connectionState.status;
  const connected = status === "connected";
  const badgeClass = statusBadgeClass(status);
  const phoneNumber = session.phoneNumber || connectionState.phoneNumber || "";
  const displayName =
    session.name ||
    connectionState.name ||
    phoneNumber ||
    t("dashboard.noAccount");

  // Completed over everything that reached a verdict — a pending job has not
  // failed, so counting it against the rate would make a healthy queue look
  // like a degrading one just for being busy.
  const decided = (stats.completed || 0) + (stats.failed || 0);
  const successRate =
    decided > 0 ? Math.round((stats.completed / decided) * 100) : null;
  const nextSend = upcoming.find((job) => job.schedule_at)?.schedule_at || null;

  useEffect(() => {
    async function load() {
      try {
        const data = await apiJson("/");
        setConnectionState(data.connectionState || { status: "disconnected" });
        setStats(data.stats || {});
        setUpcoming(data.upcoming || []);
      } catch (err) {
        setError(err.message || t("dashboard.loadFailed"));
      }
    }
    load();
  }, [t]);

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        {error && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
          </div>
        )}

        {/* The account, not a status pill with a link trailing after it.
            The full width is the point: the operator's own photo, name and
            number are what identify *which* WhatsApp this dashboard is
            driving, and "Manage session" is an action on that account, so it
            sits at the end of the same card rather than floating beside it. */}
        <div className="card mb-4 border border-base-300 bg-base-100 shadow-sm animate-fade-in-up">
          <div className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
            <WhatsAppAvatar
              image={session.profileImage}
              name={displayName}
              connected={connected}
              className="size-12"
            />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-semibold">{displayName}</span>
                <span
                  className={`badge badge-sm shrink-0 gap-1 ${badgeClass}`}
                  title={t(statusKey(status))}
                >
                  <i
                    className={`fa-solid ${statusIcon(status)}`}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">
                    {t(statusKey(status))}
                  </span>
                </span>
              </div>
              {/* LTR-pinned: a phone number reordered by bidi is unreadable. */}
              <div
                className="truncate text-sm text-base-content/60"
                dir={phoneNumber ? "ltr" : undefined}
              >
                {phoneNumber || t("dashboard.noNumberYet")}
              </div>
            </div>
            {/* Its own row on a narrow phone rather than squeezing the name
                down to a few characters; inline once there is room. */}
            <Link
              to="/session"
              className="btn btn-sm btn-outline ms-auto w-full gap-2 sm:w-auto"
            >
              <i className="fa-solid fa-mobile-screen" aria-hidden="true" />
              {/* Labelled at every width. An icon-only button here reads as an
                  empty box, and the card has room for two words. */}
              {t("dashboard.manageSession")}
            </Link>
          </div>
        </div>

        {/* Four counters used to be four full `stat` blocks, one per row on a
            phone: a whole screen of scrolling to read four numbers. They are
            now a compact grid that fits without scrolling, which leaves room
            for the things the dashboard could not show before — how the queue
            is actually doing, and when the next send is. */}
        <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {[
            {
              key: "pending",
              value: stats.pending || 0,
              icon: "fa-clock-rotate-left",
              tone: "text-status-active",
              to: "/queue?status=pending",
            },
            {
              key: "scheduled",
              value: stats.scheduled || 0,
              icon: "fa-calendar-check",
              tone: "text-warning",
              to: "/scheduled",
            },
            {
              key: "completed",
              value: stats.completed || 0,
              icon: "fa-circle-check",
              tone: "text-success",
              to: "/queue?status=completed",
            },
            {
              key: "failed",
              value: stats.failed || 0,
              icon: "fa-circle-xmark",
              tone: "text-error",
              to: "/queue?status=failed",
            },
          ].map((card) => (
            <Link
              key={card.key}
              to={card.to}
              className="card border border-base-300 bg-base-100 p-3 shadow-sm transition hover:border-primary/40 hover:shadow-md"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs text-base-content/60">
                  {t(`dashboard.${card.key}`)}
                </span>
                <i
                  className={`fa-solid ${card.icon} ${card.tone}`}
                  aria-hidden="true"
                />
              </div>
              <div className={`text-2xl font-bold ${card.tone}`}>
                {formatCount(card.value)}
              </div>
            </Link>
          ))}
        </div>

        {/* Numbers the four counters cannot express: whether sends are landing,
            how much has gone through in total, when the next one fires, and
            whether anything is moving right now. */}
        <div className="mb-6 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <div className="rounded-box border border-base-300 bg-base-100 p-3">
            <div className="text-xs text-base-content/60">
              {t("dashboard.successRate")}
            </div>
            <div className="text-lg font-semibold">
              {successRate === null ? "—" : `${formatCount(successRate)}%`}
            </div>
            {successRate !== null && (
              <progress
                className={`progress mt-1 h-1.5 ${successRate >= 90 ? "progress-success" : successRate >= 60 ? "progress-warning" : "progress-error"}`}
                value={successRate}
                max="100"
              />
            )}
          </div>
          <div className="rounded-box border border-base-300 bg-base-100 p-3">
            <div className="text-xs text-base-content/60">
              {t("dashboard.processingNow")}
            </div>
            <div className="text-lg font-semibold">
              {formatCount(stats.processing || 0)}
            </div>
          </div>
          <div className="rounded-box border border-base-300 bg-base-100 p-3">
            <div className="text-xs text-base-content/60">
              {t("dashboard.totalMessages")}
            </div>
            <div className="text-lg font-semibold">
              {formatCount(stats.total || 0)}
            </div>
          </div>
          <div className="rounded-box border border-base-300 bg-base-100 p-3">
            <div className="text-xs text-base-content/60">
              {t("dashboard.nextSend")}
            </div>
            <div
              className="truncate text-lg font-semibold"
              title={nextSend ? formatDateTime(nextSend) : undefined}
            >
              {nextSend ? formatRelative(nextSend) : "—"}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
            <div className="card-body">
              <h2 className="card-title gap-2">
                <i className="fa-solid fa-bolt text-warning" />
                {t("dashboard.quickActions")}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
                <Link
                  to="/compose"
                  className="btn btn-primary btn-lg flex-col h-auto py-4 gap-2 hover-lift"
                >
                  <i className="fa-solid fa-paper-plane text-2xl" />
                  <span>{t("dashboard.sendMessage")}</span>
                </Link>
                <Link
                  to="/compose"
                  className="btn btn-secondary btn-lg flex-col h-auto py-4 gap-2 hover-lift"
                >
                  <i className="fa-solid fa-clock text-2xl" />
                  <span>{t("dashboard.scheduleMessage")}</span>
                </Link>
                <Link
                  to="/campaign"
                  className="btn btn-accent btn-lg flex-col h-auto py-4 gap-2 hover-lift"
                >
                  <i className="fa-solid fa-bullhorn text-2xl" />
                  <span>{t("dashboard.createCampaign")}</span>
                </Link>
              </div>
            </div>
          </div>

          <div className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
            <div className="card-body">
              <h2 className="card-title gap-2">
                <i className="fa-solid fa-clock text-info" />
                {t("dashboard.upcoming")}
              </h2>
              <DataTable
                columns={[
                  t("dashboard.columnTo"),
                  t("common.type"),
                  t("nav.scheduled"),
                ]}
                empty={upcoming.length === 0}
                emptyIcon="fa-calendar-xmark"
                emptyText={t("dashboard.noScheduled")}
                tableClassName="table table-sm"
              >
                {upcoming.map((job) => (
                  <tr
                    key={job.id || job.job_id}
                    className={`hover ${CLICKABLE_ROW_CLASS}`}
                    {...rowClickProps(() => openDetails(job))}
                  >
                    {/* The name when known; the raw jid stays in the details
                        dialog with the rest of the technical fields. */}
                    <td className="max-w-[150px] truncate text-sm">
                      {recipientLabel(job, t)}
                    </td>
                    <td>
                      <span className="badge badge-sm badge-outline">
                        <i
                          className={`fa-solid ${typeIcon[job.type] || "fa-message"} me-1`}
                        />
                        {t(`messageType.${job.type}`, {
                          defaultValue: job.type,
                        })}
                      </span>
                      {job.recurrence && (
                        <span className="badge badge-sm badge-primary ms-1 gap-1">
                          <i className="fa-solid fa-repeat" />
                          {t(`recurrence.${job.recurrence}`, {
                            defaultValue: job.recurrence,
                          })}
                        </span>
                      )}
                    </td>
                    {/* `whitespace-nowrap`: "13 Aug 2026, 06:25 AM" is one
                        fact and reads as one line. Left to wrap, a phone-width
                        column broke it over four — the day, the month, the
                        year and the time each on their own row — which looks
                        like four values and is unreadable at a glance. The
                        table already scrolls (`DataTable` wraps it in
                        `overflow-x-auto`), so the space comes from there. */}
                    <td className="whitespace-nowrap text-sm">
                      {formatDateTime(job.schedule_at)}
                    </td>
                  </tr>
                ))}
              </DataTable>
              {upcoming.length > 0 ? (
                <div className="card-actions justify-end mt-4">
                  <Link to="/scheduled" className="btn btn-ghost btn-sm gap-2">
                    {t("dashboard.viewAll")}
                    <i className="fa-solid fa-arrow-right" />
                  </Link>
                </div>
              ) : (
                <div className="card-actions justify-center mt-4">
                  <Link to="/compose" className="btn btn-primary btn-sm gap-2">
                    <i className="fa-solid fa-plus" />
                    {t("dashboard.scheduleMessage")}
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>

        <JobDetails modalRef={detailsModal} job={details} />
      </div>
    </DashboardLayout>
  );
}
