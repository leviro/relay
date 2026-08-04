import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import TelegramConnection from "../components/TelegramConnection.jsx";
import ToastHost, { useToast } from "../components/Toast.jsx";
import { api } from "../lib/api.js";
import { formatDateTime } from "../lib/date.js";
import socket from "../lib/socket.js";

const defaultSync = {
  isSyncing: false,
  progress: 0,
  contactsCount: 0,
  chatsCount: 0,
  messagesCount: 0,
  isComplete: false,
};

function statusBadgeClass(status) {
  return status === "connected"
    ? "badge-success"
    : status === "connecting"
      ? "badge-warning"
      : status === "qr"
        ? "badge-info"
        : "badge-error";
}
function statusIcon(status) {
  return status === "connected"
    ? "fa-circle-check"
    : status === "connecting"
      ? "fa-spinner fa-spin"
      : status === "qr"
        ? "fa-qrcode"
        : "fa-circle-xmark";
}

export default function Session() {
  const [state, setState] = useState({ status: "disconnected" });
  const [sync, setSync] = useState(defaultSync);
  const [qrCode, setQrCode] = useState(null);
  const [loading, setLoading] = useState(false);
  const { toasts, notify, dismiss } = useToast();
  const { confirm } = useAppDialog();

  useEffect(() => {
    async function loadStatus() {
      try {
        const response = await api("/session/status");
        const data = await response.json();
        if (data.success) {
          setState(data.data);
          setSync(data.data.sync || defaultSync);
        }
      } catch {
        notify("Failed to load session status", "error");
      }
    }
    const onSession = (data) => {
      if (!data) return;
      setState((current) => ({ ...current, ...data }));
      if (data.sync) setSync(data.sync);
      if (data.status && data.status !== "qr") setQrCode(null);
    };
    const onQr = (data) => {
      if (!data) return;
      setQrCode(data.qr || null);
      setState((current) => ({ ...current, status: "qr" }));
    };
    const onSync = (data) => {
      if (data) setSync(data);
    };
    loadStatus();
    socket.connect();
    socket.on("wa:session", onSession);
    socket.on("wa:qr", onQr);
    socket.on("wa:sync:progress", onSync);
    return () => {
      socket.off("wa:session", onSession);
      socket.off("wa:qr", onQr);
      socket.off("wa:sync:progress", onSync);
    };
  }, [notify]);

  async function perform(action, failure) {
    setLoading(true);
    try {
      const response = await api(action, { method: "POST" });
      const data = await response.json();
      if (data.success) {
        notify(
          action === "/session/refresh" && data.data
            ? `Data refreshed: ${data.data.contacts} contacts, ${data.data.groups} groups`
            : data.message,
          "success",
        );
        if (action === "/session/logout") setQrCode(null);
      } else {
        notify(data.error, "error");
      }
    } catch {
      notify(failure, "error");
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    const accepted = await confirm({
      title: "Log out of WhatsApp?",
      message:
        "The current WhatsApp session will be removed. You will need to scan a new QR code to reconnect.",
      confirmLabel: "Log out",
      tone: "danger",
    });
    if (accepted) await perform("/session/logout", "Failed to logout");
  }

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 sm:mb-8">
          <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
            <i className="fa-solid fa-plug text-primary" />
            Connections
          </h1>
          <p className="text-base-content/60 mt-1">
            Every account this app can send from — WhatsApp, and both Telegram
            identities — connected and managed in one place.
          </p>
        </div>

        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-base-content/60">
          <i className="fa-brands fa-whatsapp text-success" />
          WhatsApp
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
          <div className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
            <div className="card-body">
              <h2 className="card-title gap-2">
                <i className="fa-solid fa-signal text-info" />
                Connection Status
              </h2>
              <div className="flex items-center gap-4 mt-4">
                <div
                  className={`badge badge-lg gap-2 ${statusBadgeClass(state.status)}`}
                >
                  <i className={`fa-solid ${statusIcon(state.status)}`} />
                  <span>{state.status}</span>
                </div>
                {state.retry?.isRetrying && (
                  <div className="text-sm text-warning flex items-center gap-2">
                    <i className="fa-solid fa-rotate fa-spin" />
                    Retry attempt {state.retry.attempts}/
                    {state.retry.maxAttempts}
                  </div>
                )}
              </div>
              {state.status === "connected" && (
                <>
                  <div className="mt-6 space-y-3 bg-base-200/50 rounded-lg p-4">
                    <div className="flex items-center gap-3">
                      <i className="fa-solid fa-phone text-primary" />
                      <span className="font-semibold">Phone:</span>
                      <span className="font-mono">
                        {state.phoneNumber || "Unknown"}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <i className="fa-solid fa-user text-primary" />
                      <span className="font-semibold">Name:</span>
                      <span>{state.name || "Unknown"}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <i className="fa-solid fa-clock text-primary" />
                      <span className="font-semibold">Connected:</span>
                      <span className="text-sm">
                        {state.lastConnected
                          ? formatDateTime(state.lastConnected)
                          : "Unknown"}
                      </span>
                    </div>
                  </div>
                  {(sync.isSyncing ||
                    (sync.isComplete && sync.contactsCount > 0)) && (
                    <div className="mt-4 bg-base-200/50 rounded-lg p-4 animate-fade-in-up">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <i
                            className={`fa-solid ${sync.isSyncing ? "fa-sync fa-spin text-info" : "fa-check-circle text-success"}`}
                          />
                          <span className="font-semibold">
                            {sync.isSyncing
                              ? "Syncing Data..."
                              : "Sync Complete"}
                          </span>
                        </div>
                        <span className="text-sm font-mono">
                          {sync.progress}%
                        </span>
                      </div>
                      <div className="w-full bg-base-300 rounded-full h-2.5 mb-3">
                        <div
                          className={`h-2.5 rounded-full transition-all duration-500 ease-out ${sync.isComplete ? "bg-success" : "bg-info"}`}
                          style={{ width: `${sync.progress}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-center gap-4 text-sm text-base-content/70">
                        <div className="flex items-center gap-1">
                          <i className="fa-solid fa-address-book text-xs" />
                          {sync.contactsCount} contacts
                        </div>
                        <div className="flex items-center gap-1">
                          <i className="fa-solid fa-comments text-xs" />
                          {sync.chatsCount} chats
                        </div>
                        {sync.messagesCount > 0 && (
                          <div className="flex items-center gap-1">
                            <i className="fa-solid fa-envelope text-xs" />
                            {sync.messagesCount} messages
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
              <div className="card-actions justify-end mt-6">
                {["disconnected", "logged_out"].includes(state.status) && (
                  <button
                    type="button"
                    className="btn btn-primary gap-2"
                    onClick={() =>
                      perform("/session/connect", "Failed to connect")
                    }
                    disabled={loading}
                  >
                    {loading ? (
                      <span className="loading loading-spinner" />
                    ) : (
                      <>
                        <i className="fa-solid fa-plug" />
                        Connect
                      </>
                    )}
                  </button>
                )}
                {state.status === "connected" && (
                  <button
                    type="button"
                    className="btn btn-error gap-2"
                    onClick={logout}
                    disabled={loading}
                  >
                    {loading ? (
                      <span className="loading loading-spinner" />
                    ) : (
                      <>
                        <i className="fa-solid fa-right-from-bracket" />
                        Logout
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost gap-2"
                  onClick={() =>
                    perform("/session/refresh", "Failed to refresh data")
                  }
                  disabled={loading || state.status !== "connected"}
                >
                  <i className="fa-solid fa-arrows-rotate" />
                  Refresh Data
                </button>
              </div>
            </div>
          </div>
          <div className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
            <div className="card-body items-center text-center">
              <h2 className="card-title gap-2">
                <i className="fa-solid fa-qrcode text-info" />
                QR Code
              </h2>
              {state.status === "qr" && qrCode && (
                <div className="mt-4 animate-scale-up">
                  <img
                    src={qrCode}
                    alt="WhatsApp QR Code"
                    className="max-w-70 mx-auto border-4 border-primary/20 rounded-xl shadow-lg"
                  />
                  <p className="text-sm text-base-content/60 mt-4 flex items-center justify-center gap-2">
                    <i className="fa-brands fa-whatsapp text-success" />
                    Scan this QR code with WhatsApp on your phone
                  </p>
                </div>
              )}
              {state.status === "connected" && (
                <div className="py-8">
                  <div className="text-success mb-4">
                    <i className="fa-solid fa-circle-check text-7xl animate-bounce-in" />
                  </div>
                  <p className="text-lg font-semibold">Session is active</p>
                  <p className="text-sm text-base-content/60 mt-2">
                    You're connected and ready to send messages
                  </p>
                </div>
              )}
              {state.status === "connecting" && (
                <div className="py-8">
                  <span className="loading loading-spinner loading-lg text-primary" />
                  <p className="mt-4 font-medium">Connecting to WhatsApp...</p>
                  <p className="text-sm text-base-content/60 mt-2">
                    Please wait while we establish a connection
                  </p>
                </div>
              )}
              {["disconnected", "logged_out"].includes(state.status) && (
                <div className="py-8 text-base-content/60">
                  <i className="fa-solid fa-plug-circle-xmark text-6xl opacity-30 mb-4" />
                  <p className="font-medium">No active session</p>
                  <p className="text-sm mt-2">
                    Click &quot;Connect&quot; to start a new session
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        <h2 className="mt-10 mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-base-content/60">
          <i className="fa-brands fa-telegram text-info" />
          Telegram
        </h2>
        <div className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
          <div className="card-body">
            <p className="mb-2 text-sm text-base-content/60">
              A bot and a personal account are separate credentials with
              separate reach — connect either, or both. Once connected, compose
              and mirror from{" "}
              <Link to="/telegram" className="link link-primary">
                the Telegram page
              </Link>
              .
            </p>
            <TelegramConnection />
          </div>
        </div>

        <ToastHost toasts={toasts} onDismiss={dismiss} />
      </div>
    </DashboardLayout>
  );
}
