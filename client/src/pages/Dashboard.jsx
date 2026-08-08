import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import {
  CLICKABLE_ROW_CLASS,
  rowClickProps,
} from "../components/DetailsModal.jsx";
import JobDetails from "../components/JobDetails.jsx";
import { apiJson } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";

const typeIcon = {
  text: "fa-message",
  image: "fa-image",
  video: "fa-video",
  audio: "fa-music",
};

function statusClass(status) {
  return status === "connected"
    ? "alert-success"
    : status === "connecting" || status === "qr"
      ? "alert-warning"
      : "alert-error";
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
  const detailsModal = useRef(null);
  const [details, setDetails] = useState(null);

  function openDetails(job) {
    setDetails(job);
    detailsModal.current?.showModal();
  }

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

        <div className="mb-6 flex flex-wrap items-center gap-2 animate-fade-in-up">
          <span
            className={`badge gap-1.5 py-3 ${statusClass(connectionState.status).replace("alert-", "badge-")}`}
          >
            <i className={`fa-solid ${statusIcon(connectionState.status)}`} />
            {t(statusKey(connectionState.status))}
            {(connectionState.phoneNumber || connectionState.name) && (
              <span className="opacity-75">
                · {connectionState.phoneNumber || connectionState.name}
              </span>
            )}
          </span>
          <Link to="/session" className="btn btn-ghost btn-xs gap-1.5">
            <i className="fa-solid fa-mobile-screen" />
            {t("dashboard.manageSession")}
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 md:gap-6 mb-8">
          <div
            className="stat bg-base-100 rounded-box shadow-md card-hover animate-fade-in-up"
            style={{ "--stat-index": 0 }}
          >
            <div className="stat-figure text-primary">
              <i className="fa-solid fa-clock-rotate-left text-3xl" />
            </div>
            <div className="stat-title text-base-content/75">
              {t("dashboard.pending")}
            </div>
            <div className="stat-value text-primary">
              {formatCount(stats.pending || 0)}
            </div>
            <div className="stat-desc text-base-content/75">
              {t("dashboard.pendingDesc")}
            </div>
          </div>

          <div
            className="stat bg-base-100 rounded-box shadow-md card-hover animate-fade-in-up"
            style={{ "--stat-index": 1 }}
          >
            <div className="stat-figure text-warning">
              <i className="fa-solid fa-calendar-check text-3xl" />
            </div>
            <div className="stat-title text-base-content/75">
              {t("dashboard.scheduled")}
            </div>
            <div className="stat-value text-warning">
              {formatCount(stats.scheduled || 0)}
            </div>
            <div className="stat-desc text-base-content/75">
              {t("dashboard.scheduledDesc")}
            </div>
          </div>

          <div
            className="stat bg-base-100 rounded-box shadow-md card-hover animate-fade-in-up"
            style={{ "--stat-index": 2 }}
          >
            <div className="stat-figure text-success">
              <i className="fa-solid fa-circle-check text-3xl" />
            </div>
            <div className="stat-title text-base-content/75">
              {t("dashboard.completed")}
            </div>
            <div className="stat-value text-success">
              {formatCount(stats.completed || 0)}
            </div>
            <div className="stat-desc text-base-content/75">
              {t("dashboard.completedDesc")}
            </div>
          </div>

          <div
            className="stat bg-base-100 rounded-box shadow-md card-hover animate-fade-in-up"
            style={{ "--stat-index": 3 }}
          >
            <div className="stat-figure text-error">
              <i className="fa-solid fa-circle-xmark text-3xl" />
            </div>
            <div className="stat-title text-base-content/75">
              {t("dashboard.failed")}
            </div>
            <div className="stat-value text-error">
              {formatCount(stats.failed || 0)}
            </div>
            <div className="stat-desc text-base-content/75">
              {t("dashboard.failedDesc")}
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
                      {job.recipient_name || job.recipient_phone || job.jid}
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
                    <td className="text-sm">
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
