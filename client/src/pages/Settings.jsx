import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import WhatsAppAvatar from "../components/WhatsAppAvatar.jsx";
import useWhatsAppSession from "../hooks/useWhatsAppSession.js";
import { api, apiJson } from "../lib/api.js";
import { formatDateTime } from "../lib/date.js";

function PasswordInput({ label, value, onChange, minLength, placeholder }) {
  const [show, setShow] = useState(false);
  const fieldId = useId();

  return (
    <div className="form-control mt-4">
      <label htmlFor={fieldId} className="label">
        <span className=" flex items-center gap-2">
          <i className="fa-solid fa-lock text-base-content/50" />
          {label}
        </span>
      </label>
      <div className="relative">
        <input
          id={fieldId}
          type={show ? "text" : "password"}
          className="input  w-full pr-10"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          minLength={minLength}
          placeholder={placeholder}
          required
        />
        <button
          type="button"
          className="absolute right-3 top-1/2 -translate-y-1/2 text-base-content/50 hover:text-primary"
          onClick={() => setShow(!show)}
          aria-label={show ? "Hide password" : "Show password"}
        >
          <i className={`fa-regular ${show ? "fa-eye-slash" : "fa-eye"}`} />
        </button>
      </div>
      {minLength && (
        <div className="label">
          <span className="text-sm text-base-content/50">
            Minimum {minLength} characters
          </span>
        </div>
      )}
    </div>
  );
}

function Result({ result }) {
  if (!result) return null;
  return (
    <div
      className={`alert mt-4 animate-fade-in-up ${result.success ? "alert-success" : "alert-error"}`}
    >
      <i
        className={`fa-solid ${result.success ? "fa-circle-check" : "fa-circle-xmark"}`}
      />
      <span>{result.message}</span>
    </div>
  );
}

function Status({ icon, label, value, mono }) {
  return (
    <div className="flex items-center gap-3 p-2 bg-base-200/30 rounded-lg">
      <i className={`fa-solid ${icon} text-primary w-5`} />
      <span className="text-base-content/70">{label}</span>
      <span
        className={`font-medium ml-auto text-right break-all ${mono ? "font-mono" : ""}`}
      >
        {value}
      </span>
    </div>
  );
}

const ABOUT_FACTS = [
  {
    label: "Version",
    icon: "fa-solid fa-code-branch text-primary",
    value: "1.0.0",
  },
  {
    label: "Baileys",
    icon: "fa-brands fa-whatsapp text-success",
    value: "v7.x",
  },
  {
    label: "Framework",
    icon: "fa-brands fa-node-js text-lime-500",
    value: "Express",
  },
  {
    label: "Database",
    icon: "fa-solid fa-database text-info",
    value: "MongoDB",
  },
];

function About() {
  return (
    <section className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
      <div className="card-body">
        <h2 className="card-title gap-2">
          <i className="fa-solid fa-circle-info text-primary" />
          About WhatsApp Scheduler
        </h2>
        <p className="text-base-content/70 mt-4">
          WhatsApp Scheduler is a production-ready messaging system built with
          Baileys v7. It provides a secure admin panel for managing WhatsApp
          sessions and scheduling messages.
        </p>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
          {ABOUT_FACTS.map((fact) => (
            <div
              key={fact.label}
              className="stat rounded-lg bg-base-200/50 p-3 sm:p-4"
            >
              <div className="stat-title text-xs">{fact.label}</div>
              <div className="stat-value text-lg flex items-center gap-2">
                <i className={fact.icon} />
                {fact.value}
              </div>
            </div>
          ))}
        </div>
        <p className="text-sm text-base-content/60 mt-4 text-center">
          🔒 This system is self-hosted. Your WhatsApp session and data never
          leave your server.
        </p>
      </div>
    </section>
  );
}

function TelegramConnection() {
  const { confirm } = useAppDialog();
  const connectModal = useRef(null);

  const [account, setAccount] = useState(null);
  const [personalAvailable, setPersonalAvailable] = useState(false);
  const [userStatus, setUserStatus] = useState({ connected: false });
  const [error, setError] = useState(null);

  const [botToken, setBotToken] = useState("");
  const [botBusy, setBotBusy] = useState(false);

  const [personalBusy, setPersonalBusy] = useState(false);
  const [loginPhone, setLoginPhone] = useState("");
  const [loginCode, setLoginCode] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [passwordHint, setPasswordHint] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await apiJson("/telegram");
      setAccount(data.account);
      setPersonalAvailable(Boolean(data.personalAccountAvailable));
      setError(null);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  const loadUserStatus = useCallback(async () => {
    try {
      const data = await apiJson("/telegram/user-session/status");
      setUserStatus(data);
      setPasswordHint(null);
    } catch {
      // The bot half of this card can still render on its own.
    }
  }, []);

  useEffect(() => {
    load();
    loadUserStatus();
  }, [load, loadUserStatus]);

  async function connectBot(event) {
    event.preventDefault();
    setBotBusy(true);
    try {
      const response = await api("/telegram/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ botToken }),
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setBotToken("");
      connectModal.current?.close();
      await load();
    } catch (connectError) {
      setError(connectError.message);
    } finally {
      setBotBusy(false);
    }
  }

  async function disconnectBot() {
    const accepted = await confirm({
      title: "Disconnect the Telegram bot?",
      message:
        "The stored bot token is deleted. Chats and link rules are kept, and " +
        "queued Telegram messages will retry once a bot is connected again.",
      confirmLabel: "Disconnect",
      tone: "danger",
    });
    if (!accepted) return;
    setBotBusy(true);
    try {
      await api("/telegram/disconnect", { method: "POST" });
      await load();
    } finally {
      setBotBusy(false);
    }
  }

  async function personalMutate(path, options) {
    setPersonalBusy(true);
    try {
      const response = await api(path, options);
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result.data;
    } catch (mutateError) {
      setError(mutateError.message);
      return null;
    } finally {
      setPersonalBusy(false);
    }
  }

  async function startUserLogin(event) {
    event.preventDefault();
    const data = await personalMutate("/telegram/user-session/login/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phoneNumber: loginPhone }),
    });
    if (data)
      setUserStatus({
        connected: false,
        pending: true,
        phoneNumber: loginPhone,
      });
  }

  async function submitUserCode(event) {
    event.preventDefault();
    const data = await personalMutate("/telegram/user-session/login/code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: loginCode }),
    });
    if (!data) return;
    setLoginCode("");
    if (data.needsPassword) {
      setPasswordHint(data.hint || null);
      return;
    }
    setLoginPhone("");
    setUserStatus(data);
  }

  async function submitUserPassword(event) {
    event.preventDefault();
    const data = await personalMutate("/telegram/user-session/login/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: loginPassword }),
    });
    if (!data) return;
    setLoginPassword("");
    setLoginPhone("");
    setPasswordHint(null);
    setUserStatus(data);
  }

  async function logoutUserSession() {
    const accepted = await confirm({
      title: "Disconnect your Telegram account?",
      message:
        "The saved session is revoked and deleted. You'll need to log in with " +
        "the phone number and code again to reconnect.",
      confirmLabel: "Disconnect",
      tone: "danger",
    });
    if (!accepted) return;
    const data = await personalMutate("/telegram/user-session/logout", {
      method: "POST",
    });
    if (data !== null) setUserStatus({ connected: false });
  }

  const botConnected = account?.isActive;

  return (
    <div className="space-y-4">
      {error && (
        <div className="alert alert-error text-sm">
          <i className="fa-solid fa-circle-xmark" />
          <span>{error}</span>
        </div>
      )}

      {/* Bot */}
      <div className="rounded-lg border border-base-200 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <i className="fa-brands fa-telegram text-2xl text-info" />
            <div>
              <p className="font-semibold">Telegram bot</p>
              <p className="text-xs text-base-content/60">
                {botConnected
                  ? `Connected as @${account.botUsername}`
                  : "A bot account, controlled by token — good for queued, unattended sends."}
              </p>
            </div>
          </div>
          {botConnected ? (
            <div className="flex items-center gap-2">
              <span className="badge badge-success gap-1">
                <i className="fa-solid fa-circle-check" />
                Connected
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm text-error"
                onClick={disconnectBot}
                disabled={botBusy}
              >
                Disconnect
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-info btn-sm gap-2"
              onClick={() => connectModal.current?.showModal()}
            >
              <i className="fa-brands fa-telegram" />
              Connect bot
            </button>
          )}
        </div>
      </div>

      {/* Personal account */}
      <div className="rounded-lg border border-base-200 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <i className="fa-solid fa-user-shield text-2xl text-info" />
            <div>
              <p className="font-semibold">Telegram personal account</p>
              <p className="text-xs text-base-content/60">
                {!personalAvailable
                  ? "Requires TELEGRAM_API_ID and TELEGRAM_API_HASH on the server (from my.telegram.org/apps)."
                  : userStatus.connected
                    ? `Connected as ${userStatus.username ? `@${userStatus.username}` : userStatus.phoneNumber}`
                    : "Log in with a real phone number — sees and sends to the account's actual chats and channels."}
              </p>
            </div>
          </div>
          {personalAvailable && userStatus.connected && (
            <button
              type="button"
              className="btn btn-ghost btn-sm text-error"
              onClick={logoutUserSession}
              disabled={personalBusy}
            >
              Disconnect
            </button>
          )}
        </div>

        {personalAvailable && !userStatus.connected && (
          <div className="mt-4 max-w-sm">
            {!userStatus.pending && !passwordHint && (
              <form onSubmit={startUserLogin} className="space-y-3">
                <input
                  type="tel"
                  className="input w-full"
                  placeholder="+201234567890"
                  value={loginPhone}
                  onChange={(event) => setLoginPhone(event.target.value)}
                  required
                />
                <button
                  type="submit"
                  className="btn btn-info btn-sm gap-2"
                  disabled={personalBusy || !loginPhone}
                >
                  {personalBusy && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  Send code
                </button>
              </form>
            )}

            {userStatus.pending && !passwordHint && (
              <form onSubmit={submitUserCode} className="space-y-3">
                <p className="text-sm text-base-content/70">
                  Enter the code Telegram sent to{" "}
                  <span className="font-medium">{userStatus.phoneNumber}</span>.
                </p>
                <input
                  type="text"
                  inputMode="numeric"
                  className="input w-full font-mono"
                  placeholder="12345"
                  value={loginCode}
                  onChange={(event) => setLoginCode(event.target.value)}
                  required
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="btn btn-info btn-sm gap-2"
                    disabled={personalBusy || !loginCode}
                  >
                    {personalBusy && (
                      <span className="loading loading-spinner loading-xs" />
                    )}
                    Verify code
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setUserStatus({ connected: false });
                      setLoginCode("");
                    }}
                  >
                    Start over
                  </button>
                </div>
              </form>
            )}

            {passwordHint !== null && (
              <form onSubmit={submitUserPassword} className="space-y-3">
                <p className="text-sm text-base-content/70">
                  This account has two-factor authentication enabled.
                  {passwordHint ? ` Hint: ${passwordHint}` : ""}
                </p>
                <input
                  type="password"
                  className="input w-full"
                  placeholder="2FA password"
                  value={loginPassword}
                  onChange={(event) => setLoginPassword(event.target.value)}
                  required
                />
                <button
                  type="submit"
                  className="btn btn-info btn-sm gap-2"
                  disabled={personalBusy || !loginPassword}
                >
                  {personalBusy && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  Verify password
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      <p className="text-xs text-base-content/50">
        Once connected, compose, sync, and send from{" "}
        <Link to="/telegram" className="link link-primary">
          the Telegram page
        </Link>
        .
      </p>

      <dialog ref={connectModal} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box">
          <form onSubmit={connectBot}>
            <h3 className="mb-2 text-lg font-bold">Connect a Telegram bot</h3>
            <p className="mb-4 text-sm text-base-content/60">
              Message{" "}
              <a
                href="https://t.me/BotFather"
                target="_blank"
                rel="noreferrer"
                className="link"
              >
                @BotFather
              </a>
              , run <code>/newbot</code>, and paste the token it gives you. The
              token is verified before it is stored, and is never shown again
              afterwards.
            </p>
            <input
              type="password"
              className="input w-full font-mono"
              placeholder="123456789:AA…"
              value={botToken}
              onChange={(event) => setBotToken(event.target.value)}
              required
            />
            <div className="modal-action">
              <button
                type="button"
                className="btn"
                onClick={() => connectModal.current?.close()}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-info" disabled={botBusy}>
                {botBusy && (
                  <span className="loading loading-spinner loading-xs" />
                )}
                Connect
              </button>
            </div>
          </form>
        </div>
        <ModalBackdrop modalRef={connectModal} label="Close connect form" />
      </dialog>
    </div>
  );
}

function ConnectedAccounts({ whatsAppSession }) {
  return (
    <section className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
      <div className="card-body">
        <h2 className="card-title gap-2 mb-2">
          <i className="fa-solid fa-link text-info" />
          Connected Accounts
        </h2>
        <p className="text-sm text-base-content/60 mb-4">
          Manage which messaging accounts this app can send from.
        </p>

        <div className="rounded-lg border border-base-200 p-4 mb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <i className="fa-brands fa-whatsapp text-2xl text-success" />
              <div>
                <p className="font-semibold">WhatsApp</p>
                <p className="text-xs text-base-content/60">
                  {whatsAppSession.status === "connected"
                    ? whatsAppSession.name ||
                      whatsAppSession.phoneNumber ||
                      "Connected"
                    : "Not connected — required to compose or schedule."}
                </p>
              </div>
            </div>
            <Link to="/session" className="btn btn-outline btn-sm gap-2">
              <i className="fa-solid fa-plug" />
              {whatsAppSession.status === "connected" ? "Manage" : "Connect"}
            </Link>
          </div>
        </div>

        <TelegramConnection />
      </div>
    </section>
  );
}

export default function Settings() {
  const navigate = useNavigate();
  const whatsAppSession = useWhatsAppSession();
  const usernameModal = useRef(null);
  const [user, setUser] = useState({ username: "" });
  const [security, setSecurity] = useState({});
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passwordResult, setPasswordResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [usernamePassword, setUsernamePassword] = useState("");
  const [usernameResult, setUsernameResult] = useState(null);
  const [usernameLoading, setUsernameLoading] = useState(false);

  useEffect(() => {
    api("/settings")
      .then((response) => response.json())
      .then((result) => {
        if (!result.success) throw new Error(result.error);
        setUser(result.data.user);
        setSecurity(result.data.securityStatus);
      })
      .catch((err) =>
        setPasswordResult({ success: false, message: err.message }),
      );
  }, []);

  async function changePassword(event) {
    event.preventDefault();
    if (next !== confirm) {
      setPasswordResult({ success: false, message: "Passwords do not match" });
      return;
    }
    if (next.length < 8) {
      setPasswordResult({
        success: false,
        message: "Password must be at least 8 characters",
      });
      return;
    }

    setLoading(true);
    try {
      const response = await api("/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = await response.json();
      setPasswordResult({
        success: data.success,
        message: data.success ? data.message : data.error,
      });
      if (data.success) {
        setCurrent("");
        setNext("");
        setConfirm("");
        window.setTimeout(() => {
          navigate("/auth/login", { replace: true });
        }, 2000);
      }
    } catch {
      setPasswordResult({ success: false, message: "An error occurred" });
    } finally {
      setLoading(false);
    }
  }

  async function changeUsername(event) {
    event.preventDefault();
    if (newUsername.length < 3) {
      setUsernameResult({
        success: false,
        message: "Username must be at least 3 characters",
      });
      return;
    }

    setUsernameLoading(true);
    try {
      const response = await api("/auth/change-username", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newUsername,
          currentPassword: usernamePassword,
        }),
      });
      const data = await response.json();
      setUsernameResult({
        success: data.success,
        message: data.success ? data.message : data.error,
      });
      if (data.success)
        window.setTimeout(() => {
          navigate("/auth/login", { replace: true });
        }, 2000);
    } catch {
      setUsernameResult({ success: false, message: "An error occurred" });
    } finally {
      setUsernameLoading(false);
    }
  }

  const passwordChangedDays = security.passwordChangedAt
    ? Math.floor((Date.now() - new Date(security.passwordChangedAt)) / 864e5)
    : null;
  const passwordChangedLabel =
    passwordChangedDays === null
      ? "Never"
      : passwordChangedDays === 0
        ? "Today"
        : passwordChangedDays === 1
          ? "Yesterday"
          : `${passwordChangedDays} days ago`;

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 sm:mb-8">
          <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
            <i className="fa-solid fa-gear text-primary" />
            Settings
          </h1>
          <p className="text-base-content/60 mt-1">
            Manage your account and preferences
          </p>
        </div>

        <div className="flex flex-col gap-8">
          <section className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
            <div className="card-body lg:grid lg:grid-cols-2 gap-8">
              <div>
                <h2 className="card-title gap-2 mb-2">
                  <i className="fa-solid fa-user-circle text-info" />
                  Account Information
                </h2>
                <div className="flex items-center gap-4 p-4 bg-base-200/50 rounded-lg">
                  <WhatsAppAvatar
                    image={whatsAppSession.profileImage}
                    name={whatsAppSession.name || user.username}
                    connected={whatsAppSession.status === "connected"}
                    className="size-12 text-xl"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold flex items-center gap-2">
                      <span className="truncate">{user.username}</span>
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost btn-circle text-primary shrink-0"
                        title="Change Username"
                        onClick={() => {
                          setNewUsername("");
                          setUsernamePassword("");
                          setUsernameResult(null);
                          usernameModal.current?.showModal();
                        }}
                      >
                        <i className="fa-solid fa-pen" />
                      </button>
                    </p>
                    <p className="text-sm text-base-content/60">
                      Administrator
                      {whatsAppSession.status === "connected" && (
                        <span className="ml-2 text-success">
                          ·{" "}
                          {whatsAppSession.name || whatsAppSession.phoneNumber}
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="mt-6">
                  <h3 className="font-semibold flex items-center gap-2 mb-3">
                    <i className="fa-solid fa-shield-halved text-success" />
                    Security Status
                  </h3>
                  <div className="space-y-3 text-sm">
                    <Status
                      icon="fa-clock"
                      label="Last login:"
                      value={
                        security.lastLogin
                          ? formatDateTime(security.lastLogin)
                          : "Never"
                      }
                    />
                    <Status
                      icon="fa-globe"
                      label="Last login IP:"
                      value={security.lastLoginIp || "N/A"}
                      mono
                    />
                    <Status
                      icon="fa-key"
                      label="Password changed:"
                      value={passwordChangedLabel}
                    />
                    <div className="flex items-center gap-3 p-2 bg-base-200/30 rounded-lg">
                      <i className="fa-solid fa-desktop text-success w-5" />
                      <span className="text-base-content/70">
                        Active sessions:
                      </span>
                      <span className="badge badge-success badge-sm ml-auto">
                        {security.activeSessions || 0}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <h2 className="card-title gap-2">
                  <i className="fa-solid fa-key text-warning" />
                  Change Password
                </h2>
                <form className="mt-4" onSubmit={changePassword}>
                  <PasswordInput
                    label="Current Password"
                    value={current}
                    onChange={setCurrent}
                  />
                  <PasswordInput
                    label="New Password"
                    value={next}
                    onChange={setNext}
                    minLength={8}
                  />
                  <PasswordInput
                    label="Confirm New Password"
                    value={confirm}
                    onChange={setConfirm}
                  />
                  <div className="form-control mt-6">
                    <button
                      type="submit"
                      className="btn btn-primary gap-2"
                      disabled={loading}
                    >
                      {loading ? (
                        <span className="loading loading-spinner" />
                      ) : (
                        <>
                          <i className="fa-solid fa-check" />
                          Change Password
                        </>
                      )}
                    </button>
                  </div>
                </form>
                <Result result={passwordResult} />
              </div>
            </div>
          </section>

          <ConnectedAccounts whatsAppSession={whatsAppSession} />

          <About />
        </div>

        <dialog
          ref={usernameModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <h3 className="font-bold text-lg flex items-center gap-2">
              <i className="fa-solid fa-user-pen text-primary" />
              Change Username
            </h3>
            <p className="py-4 text-sm text-base-content/70">
              Enter your new username and confirm with your password. You will
              need to login again after changing.
            </p>
            <form onSubmit={changeUsername}>
              <div className="form-control">
                <label htmlFor="new-username" className="label">
                  <span>New Username</span>
                </label>
                <input
                  id="new-username"
                  type="text"
                  className="input  w-full"
                  value={newUsername}
                  onChange={(event) => setNewUsername(event.target.value)}
                  minLength="3"
                  required
                />
              </div>
              <PasswordInput
                label="Current Password"
                value={usernamePassword}
                onChange={setUsernamePassword}
                placeholder="Confirm with password"
              />
              <Result result={usernameResult} />
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => usernameModal.current?.close()}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={usernameLoading}
                >
                  {usernameLoading && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  Save Changes
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop modalRef={usernameModal} label="Close username form" />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
