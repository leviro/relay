import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../components/DashboardLayout.jsx";
import { apiJson } from "../lib/api.js";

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

function statusTitle(status) {
  return status === "connected"
    ? "Connected"
    : status === "connecting"
      ? "Connecting..."
      : status === "qr"
        ? "Waiting for QR scan"
        : "Disconnected";
}

export default function Dashboard() {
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

  useEffect(() => {
    async function load() {
      try {
        const data = await apiJson("/");
        setConnectionState(data.connectionState || { status: "disconnected" });
        setStats(data.stats || {});
        setUpcoming(data.upcoming || []);
      } catch (err) {
        setError(err.message || "Failed to load dashboard");
      }
    }
    load();
  }, []);

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        {error && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
          </div>
        )}

        <div
          className={`alert mb-6 flex-col items-start animate-fade-in-up sm:flex-row sm:items-center ${statusClass(connectionState.status)}`}
        >
          <i
            className={`fa-solid ${statusIcon(connectionState.status)} text-xl`}
          />
          <div>
            <h3 className="font-bold">{statusTitle(connectionState.status)}</h3>
            <div className="text-xs">
              {connectionState.phoneNumber || connectionState.name || ""}
            </div>
          </div>
          <Link to="/session" className="btn btn-sm w-full gap-2 sm:w-auto">
            <i className="fa-solid fa-mobile-screen" />
            Manage Session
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
            <div className="stat-title">Pending</div>
            <div className="stat-value text-primary">{stats.pending || 0}</div>
            <div className="stat-desc">Messages in queue</div>
          </div>

          <div
            className="stat bg-base-100 rounded-box shadow-md card-hover animate-fade-in-up"
            style={{ "--stat-index": 1 }}
          >
            <div className="stat-figure text-warning">
              <i className="fa-solid fa-calendar-check text-3xl" />
            </div>
            <div className="stat-title">Scheduled</div>
            <div className="stat-value text-warning">
              {stats.scheduled || 0}
            </div>
            <div className="stat-desc">Upcoming messages</div>
          </div>

          <div
            className="stat bg-base-100 rounded-box shadow-md card-hover animate-fade-in-up"
            style={{ "--stat-index": 2 }}
          >
            <div className="stat-figure text-success">
              <i className="fa-solid fa-circle-check text-3xl" />
            </div>
            <div className="stat-title">Completed</div>
            <div className="stat-value text-success">
              {stats.completed || 0}
            </div>
            <div className="stat-desc">Messages sent</div>
          </div>

          <div
            className="stat bg-base-100 rounded-box shadow-md card-hover animate-fade-in-up"
            style={{ "--stat-index": 3 }}
          >
            <div className="stat-figure text-error">
              <i className="fa-solid fa-circle-xmark text-3xl" />
            </div>
            <div className="stat-title">Failed</div>
            <div className="stat-value text-error">{stats.failed || 0}</div>
            <div className="stat-desc">Failed deliveries</div>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
            <div className="card-body">
              <h2 className="card-title gap-2">
                <i className="fa-solid fa-bolt text-warning" />
                Quick Actions
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
                <Link
                  to="/compose"
                  className="btn btn-primary btn-lg flex-col h-auto py-4 gap-2 hover-lift"
                >
                  <i className="fa-solid fa-pen-to-square text-2xl" />
                  <span>Compose</span>
                </Link>
                <Link
                  to="/queue"
                  className="btn btn-secondary btn-lg flex-col h-auto py-4 gap-2 hover-lift"
                >
                  <i className="fa-solid fa-list-check text-2xl" />
                  <span>View Queue</span>
                </Link>
                <Link
                  to="/session"
                  className="btn btn-accent btn-lg flex-col h-auto py-4 gap-2 hover-lift"
                >
                  <i className="fa-solid fa-mobile-screen text-2xl" />
                  <span>Session</span>
                </Link>
              </div>

              <div className="divider">More</div>
              <div className="flex flex-wrap gap-2">
                <Link to="/contacts" className="btn btn-outline btn-sm gap-2">
                  <i className="fa-solid fa-address-book" />
                  Contacts
                </Link>
                <Link to="/templates" className="btn btn-outline btn-sm gap-2">
                  <i className="fa-solid fa-file-lines" />
                  Templates
                </Link>
                <Link to="/calendar" className="btn btn-outline btn-sm gap-2">
                  <i className="fa-solid fa-calendar-days" />
                  Calendar
                </Link>
              </div>
            </div>
          </div>

          <div className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
            <div className="card-body">
              <h2 className="card-title gap-2">
                <i className="fa-solid fa-clock text-info" />
                Upcoming Scheduled Messages
              </h2>
              {upcoming.length > 0 ? (
                <>
                  <div className="overflow-x-auto">
                    <table className="table table-sm">
                      <thead>
                        <tr>
                          <th>To</th>
                          <th>Type</th>
                          <th>Scheduled</th>
                        </tr>
                      </thead>
                      <tbody>
                        {upcoming.map((job) => (
                          <tr key={job._id || job.id} className="hover">
                            <td className="max-w-[150px] truncate font-mono text-sm">
                              {job.jid}
                            </td>
                            <td>
                              <span className="badge badge-sm badge-outline">
                                <i
                                  className={`fa-solid ${typeIcon[job.type] || "fa-message"} mr-1`}
                                />
                                {job.type}
                              </span>
                            </td>
                            <td className="text-sm">
                              {new Date(job.schedule_at).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="card-actions justify-end mt-4">
                    <Link
                      to="/scheduled"
                      className="btn btn-ghost btn-sm gap-2"
                    >
                      View All
                      <i className="fa-solid fa-arrow-right" />
                    </Link>
                  </div>
                </>
              ) : (
                <div className="text-center py-8 text-base-content/60">
                  <i className="fa-solid fa-calendar-xmark text-4xl mb-4 opacity-30" />
                  <p>No scheduled messages</p>
                  <Link
                    to="/compose"
                    className="btn btn-primary btn-sm mt-4 gap-2"
                  >
                    <i className="fa-solid fa-plus" />
                    Schedule a message
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
