import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import ExplainedAction from "../components/ExplainedAction.jsx";
import TelegramConnection from "../components/TelegramConnection.jsx";
import { useToast } from "../components/Toast.jsx";
import { api } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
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

/** What each session command reports on success, in the user's language. */
const SESSION_ACTION_MESSAGES = {
  "/session/connect": "session.connectStarted",
  "/session/reconnect": "session.reconnectStarted",
  "/session/logout": "session.loggedOut",
  "/session/refresh": "session.refreshRequested",
};

export default function Session() {
  const { t } = useTranslation();
  const [state, setState] = useState({ status: "disconnected" });
  const [sync, setSync] = useState(defaultSync);
  const [qrCode, setQrCode] = useState(null);
  const [loading, setLoading] = useState(false);
  const { notify } = useToast();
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
        notify(t("session.loadFailed"), "error");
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
  }, [notify, t]);

  async function perform(action, failure) {
    setLoading(true);
    try {
      const response = await api(action, { method: "POST" });
      const data = await response.json();
      if (data.success) {
        // The server's own `message` is English prose. Everything it can say
        // here is already known from the action that was dispatched, so the
        // localized copy wins and the server string is only a last resort for
        // an action this map has not learned about.
        notify(
          action === "/session/refresh" && data.data
            ? t("session.refreshed", {
                contacts: formatCount(data.data.contacts),
                groups: formatCount(data.data.groups),
              })
            : SESSION_ACTION_MESSAGES[action]
              ? t(SESSION_ACTION_MESSAGES[action])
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
      title: t("session.logoutTitle"),
      message: t("session.logoutBody"),
      confirmLabel: t("nav.logout"),
      tone: "danger",
    });
    if (accepted) await perform("/session/logout", t("session.logoutFailed"));
  }

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 sm:mb-8">
          <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
            <i className="fa-solid fa-plug text-primary" />
            {t("nav.connections")}
          </h1>
          <p className="text-base-content/60 mt-1">{t("session.subtitle")}</p>
        </div>

        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-base-content/60">
          <i className="fa-brands fa-whatsapp text-success" />
          WhatsApp
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
          <div className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
            <div className="card-body">
              {/* Sign out is a small icon at the top of the card, not a wide
                  red button in the action row.
                  It ends the WhatsApp pairing: the operator scans a QR again
                  to get back, and every scheduled send waits until they do.
                  That is a rare, deliberate act, and it was sitting at the
                  same size and in the same row as "reconnect" and "refresh",
                  which are routine and safe — three buttons of equal weight,
                  one of which costs a phone and five minutes. Its label lives
                  in the tooltip and the accessible name; the icon carries it
                  visually, the way a destructive control usually is. */}
              <div className="flex items-start justify-between gap-3">
                <h2 className="card-title gap-2">
                  <i className="fa-solid fa-signal text-info" />
                  {t("session.connectionStatus")}
                </h2>
                {state.status === "connected" && (
                  <div
                    className="tooltip tooltip-left"
                    data-tip={t("session.logoutHint")}
                  >
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-circle text-error"
                      onClick={logout}
                      disabled={loading}
                      aria-label={t("nav.logout")}
                    >
                      {loading ? (
                        <span className="loading loading-spinner loading-xs" />
                      ) : (
                        <i className="fa-solid fa-right-from-bracket" />
                      )}
                    </button>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-4 mt-4">
                <div
                  className={`badge badge-lg gap-2 ${statusBadgeClass(state.status)}`}
                >
                  <i className={`fa-solid ${statusIcon(state.status)}`} />
                  <span>
                    {t(`connection.${state.status}`, {
                      defaultValue: state.status,
                    })}
                  </span>
                </div>
                {state.retry?.isRetrying && (
                  <div className="text-sm text-warning flex items-center gap-2">
                    <i className="fa-solid fa-rotate fa-spin" />
                    {/* No "of N" any more: reconnection does not stop, so a
                        denominator would be a promise the app cannot keep. */}
                    {t("session.retryAttempt", {
                      attempt: state.retry.attempts,
                    })}
                  </div>
                )}
              </div>
              {/* A stored session that will not decrypt. Deliberately not a
                  "no session" state: the pairing is still live on the phone,
                  so the fix is the key, not a new QR scan. */}
              {state.authError && (
                <div
                  role="alert"
                  className="alert alert-error mt-4 items-start"
                >
                  <i className="fa-solid fa-key mt-1" />
                  <div className="min-w-0">
                    <h3 className="font-bold">
                      {t("session.decryptFailedTitle")}
                    </h3>
                    <p className="text-sm">{t("session.decryptFailedBody")}</p>
                    <p className="mt-2 text-sm">
                      {t("session.decryptFailedRecovery")}
                    </p>
                  </div>
                </div>
              )}
              {state.status === "connected" && (
                <>
                  <div className="mt-6 space-y-3 bg-base-200/50 rounded-lg p-4">
                    <div className="flex items-center gap-3">
                      <i className="fa-solid fa-phone text-primary" />
                      <span className="font-semibold">
                        {t("session.phone")}
                      </span>
                      <span className="font-mono">
                        {state.phoneNumber || t("common.unknown")}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <i className="fa-solid fa-user text-primary" />
                      <span className="font-semibold">
                        {t("session.nameLabel")}
                      </span>
                      <span>{state.name || t("common.unknown")}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <i className="fa-solid fa-clock text-primary" />
                      <span className="font-semibold">
                        {t("session.connectedAt")}
                      </span>
                      <span className="text-sm">
                        {state.lastConnected
                          ? formatDateTime(state.lastConnected)
                          : t("common.unknown")}
                      </span>
                    </div>
                    {/* Reported by the worker from the socket it actually
                        built, not read back from the settings — and a proxy
                        that cannot be reached fails the connect outright, so
                        "connected" here means the traffic really went through
                        it. */}
                    {state.proxy && (
                      <div className="flex items-center gap-3">
                        <i
                          className={`fa-solid ${state.proxy.enabled ? "fa-shield-halved text-success" : "fa-globe text-base-content/50"}`}
                        />
                        <span className="font-semibold">
                          {t("session.connectionRoute")}
                        </span>
                        {state.proxy.enabled ? (
                          <code dir="ltr" className="min-w-0 truncate text-sm">
                            {state.proxy.urlMasked}
                          </code>
                        ) : (
                          <span className="text-sm">
                            {t("session.routeDirect")}
                          </span>
                        )}
                      </div>
                    )}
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
                              ? t("session.syncing")
                              : t("session.syncComplete")}
                          </span>
                        </div>
                        <span className="text-sm font-mono">
                          {t("session.percent", {
                            value: formatCount(sync.progress),
                          })}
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
                          {t("session.contactCount", {
                            count: sync.contactsCount,
                          })}
                        </div>
                        <div className="flex items-center gap-1">
                          <i className="fa-solid fa-comments text-xs" />
                          {t("session.chatCount", { count: sync.chatsCount })}
                        </div>
                        {sync.messagesCount > 0 && (
                          <div className="flex items-center gap-1">
                            <i className="fa-solid fa-envelope text-xs" />
                            {t("session.messageCount", {
                              count: sync.messagesCount,
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
              {/* The two routine actions, each saying what it does under its
                  own name. They were a pair of identical ghost buttons with
                  two near-identical circular-arrow icons, next to a red
                  "Sign out" — so the safe pair looked incidental and the
                  destructive one looked like the primary action. Now: one
                  outlined button each, distinct icons (a plug being re-seated
                  for the connection, a downward sync for the data), and a line
                  under each saying what it costs. */}
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {["disconnected", "logged_out"].includes(state.status) && (
                  <button
                    type="button"
                    className="btn btn-primary gap-2 sm:col-span-2"
                    onClick={() =>
                      perform("/session/connect", t("session.connectFailed"))
                    }
                    disabled={loading}
                  >
                    {loading ? (
                      <span className="loading loading-spinner" />
                    ) : (
                      <>
                        <i className="fa-solid fa-plug" />
                        {t("common.connect")}
                      </>
                    )}
                  </button>
                )}

                {/* Two routine, safe actions, side by side and the same
                    weight — reconnect keeps the pairing (no QR afterwards, and
                    it is how a changed proxy reaches a live session, since
                    Connect is a no-op while connected), refresh only re-reads
                    the directory.

                    Their explanations used to sit under them as two paragraphs
                    each, which is four lines of prose about two buttons and
                    pushed the QR card off a phone screen entirely. The
                    explanation is a hover tooltip now and, for anyone not
                    hovering, a description the screen reader still reads —
                    `sr-only` rather than dropped, because "reconnect" and
                    "refresh data" are close enough in name that the difference
                    between them is the part worth keeping. */}
                <div className="grid gap-2 sm:grid-cols-2">
                  <ExplainedAction
                    id="session-reconnect"
                    hint={t("session.reconnectHint")}
                  >
                    <button
                      type="button"
                      aria-describedby="session-reconnect-hint"
                      className="btn btn-outline w-full justify-center gap-2"
                      onClick={() =>
                        perform(
                          "/session/reconnect",
                          t("session.reconnectFailed"),
                        )
                      }
                      disabled={loading || state.status === "logged_out"}
                    >
                      <i className="fa-solid fa-plug-circle-bolt text-info" />
                      <span className="truncate">{t("session.reconnect")}</span>
                    </button>
                  </ExplainedAction>

                  <ExplainedAction
                    id="session-refresh"
                    hint={t("session.refreshDataHint")}
                  >
                    <button
                      type="button"
                      aria-describedby="session-refresh-hint"
                      className="btn btn-outline w-full justify-center gap-2"
                      onClick={() =>
                        perform("/session/refresh", t("session.refreshFailed"))
                      }
                      disabled={loading || state.status !== "connected"}
                    >
                      <i className="fa-solid fa-cloud-arrow-down text-primary" />
                      <span className="truncate">
                        {t("session.refreshData")}
                      </span>
                    </button>
                  </ExplainedAction>
                </div>
              </div>
            </div>
          </div>
          <div className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
            <div className="card-body items-center text-center">
              <h2 className="card-title gap-2">
                <i className="fa-solid fa-qrcode text-info" />
                {t("session.qrCode")}
              </h2>
              {state.status === "qr" && qrCode && (
                <div className="mt-4 animate-scale-up">
                  <img
                    src={qrCode}
                    alt={t("session.qrAlt")}
                    className="max-w-70 mx-auto border-4 border-primary/20 rounded-xl shadow-lg"
                  />
                  <p className="text-sm text-center text-base-content/60 mt-4 flex items-center justify-center gap-2">
                    <i className="fa-brands fa-whatsapp text-success" />
                    {t("session.qrHint")}
                  </p>
                </div>
              )}
              {state.status === "connected" && (
                <div className="py-8">
                  <div className="text-success mb-4">
                    <i className="fa-solid fa-circle-check text-7xl animate-bounce-in" />
                  </div>
                  <p className="text-lg text-center font-semibold">
                    {t("session.active")}
                  </p>
                  <p className="text-sm text-center text-base-content/60 mt-2">
                    {t("session.activeHint")}
                  </p>
                </div>
              )}
              {state.status === "connecting" && (
                <div className="py-8">
                  <span className="loading loading-spinner loading-lg text-primary" />
                  <p className="mt-4 font-medium text-center">
                    {t("session.connectingTitle")}
                  </p>
                  <p className="text-sm text-center text-base-content/60 mt-2">
                    {t("session.connectingHint")}
                  </p>
                </div>
              )}
              {["disconnected", "logged_out"].includes(state.status) && (
                <div className="py-8 text-base-content/60">
                  <i className="fa-solid fa-plug-circle-xmark text-6xl opacity-30 mb-4" />
                  <p className="font-medium text-center">
                    {t("session.noSession")}
                  </p>
                  <p className="text-sm text-center mt-2">
                    {t("session.noSessionHint")}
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
              {t("session.telegramIntro")}{" "}
              <Link to="/telegram" className="link link-primary">
                {t("session.telegramPageLink")}
              </Link>
            </p>
            <TelegramConnection />
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
