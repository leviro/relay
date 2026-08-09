import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import DashboardLayout from "../components/DashboardLayout.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import WhatsAppAvatar from "../components/WhatsAppAvatar.jsx";
import useWhatsAppSession from "../hooks/useWhatsAppSession.js";
import { api, apiJson } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";

function PasswordInput({ label, value, onChange, minLength, placeholder }) {
  const { t } = useTranslation();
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
          className="input  w-full pe-10"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          minLength={minLength}
          placeholder={placeholder}
          required
        />
        <button
          type="button"
          className="absolute end-3 top-1/2 -translate-y-1/2 text-base-content/50 hover:text-primary"
          onClick={() => setShow(!show)}
          aria-label={show ? t("login.hidePassword") : t("login.showPassword")}
        >
          <i className={`fa-regular ${show ? "fa-eye-slash" : "fa-eye"}`} />
        </button>
      </div>
      {minLength && (
        <div className="label">
          <span className="text-sm text-base-content/50">
            {t("settings.minimumCharacters", { count: minLength })}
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
        className={`font-medium ms-auto text-end break-all ${mono ? "font-mono" : ""}`}
      >
        {value}
      </span>
    </div>
  );
}

/**
 * Where the WhatsApp connection leaves from. Three modes, one decision: the
 * server's .env default, forced-direct, or a URL typed here. The server only
 * ever returns masked URLs, so the input starts empty and "blank keeps the
 * saved one" — the password never round-trips through the browser.
 */
function ConnectionProxySection({ data, onSaved }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState(data.mode);
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [result, setResult] = useState(null);

  // The saved mode can change from outside this form (another tab, a fresh
  // load) — follow it without remounting, so the result alert survives a save.
  useEffect(() => setMode(data.mode), [data.mode]);

  const modes = [
    {
      key: "env",
      icon: "fa-file-lines",
      label: t("settings.proxyModeEnv"),
      hint: data.envConfigured ? null : t("settings.proxyModeEnvNone"),
      value: data.envConfigured ? data.envUrlMasked : null,
    },
    {
      key: "direct",
      icon: "fa-arrow-right",
      label: t("settings.proxyModeDirect"),
      hint: t("settings.proxyModeDirectHint"),
      value: null,
    },
    {
      key: "custom",
      icon: "fa-shuffle",
      label: t("settings.proxyModeCustom"),
      hint: null,
      value: data.customUrlMasked,
    },
  ];

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setResult(null);
    try {
      const response = await api("/settings/proxy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, url }),
      });
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error);
      onSaved(payload.data);
      setUrl("");
      setResult({ success: true, message: t("settings.proxySaved") });
    } catch (err) {
      setResult({ success: false, message: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function reconnect() {
    setReconnecting(true);
    setResult(null);
    try {
      const response = await api("/session/connect", { method: "POST" });
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error);
      setResult({ success: true, message: t("settings.proxyReconnecting") });
    } catch (err) {
      setResult({ success: false, message: err.message });
    } finally {
      setReconnecting(false);
    }
  }

  return (
    <section className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
      <div className="card-body">
        <h2 className="card-title gap-2">
          <i className="fa-solid fa-network-wired text-primary" />
          {t("settings.proxyTitle")}
        </h2>
        <p className="text-sm text-base-content/60">
          {t("settings.proxySubtitle")}
        </p>

        <form onSubmit={save} className="mt-4 space-y-2">
          {modes.map((entry) => (
            <label
              key={entry.key}
              className={`flex cursor-pointer items-start gap-3 rounded-box border p-3 transition-colors ${
                mode === entry.key
                  ? "border-primary bg-primary/5"
                  : "border-base-300 hover:bg-base-200/40"
              }`}
            >
              <input
                type="radio"
                name="proxy-mode"
                className="radio radio-primary radio-sm mt-0.5"
                checked={mode === entry.key}
                onChange={() => setMode(entry.key)}
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <i
                    className={`fa-solid ${entry.icon} text-base-content/50`}
                  />
                  {entry.label}
                </span>
                {entry.value && (
                  <code
                    dir="ltr"
                    className="mt-1 block truncate text-xs text-base-content/60"
                  >
                    {entry.value}
                  </code>
                )}
                {entry.hint && (
                  <span className="mt-1 block text-xs text-base-content/50">
                    {entry.hint}
                  </span>
                )}
                {entry.key === "custom" && mode === "custom" && (
                  <input
                    type="text"
                    dir="ltr"
                    className="input input-sm mt-2 w-full font-mono"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    placeholder={
                      data.customUrlMasked
                        ? t("settings.proxyKeepPlaceholder")
                        : "socks5://user:pass@host:1080"
                    }
                  />
                )}
              </span>
            </label>
          ))}

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="submit"
              className="btn btn-primary btn-sm gap-2"
              disabled={saving}
            >
              {saving ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <i className="fa-solid fa-check" />
              )}
              {t("common.save")}
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm gap-2"
              onClick={reconnect}
              disabled={reconnecting}
            >
              {reconnecting ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <i className="fa-solid fa-rotate" />
              )}
              {t("settings.proxyReconnect")}
            </button>
            <span className="text-xs text-base-content/50">
              {t("settings.proxyApplyHint")}
            </span>
          </div>
        </form>

        <Result result={result} />
      </div>
    </section>
  );
}

const ABOUT_FACTS = [
  {
    key: "settings.aboutVersion",
    icon: "fa-solid fa-code-branch text-primary",
    value: "1.0.0",
  },
  {
    // "Baileys" is the library's name, not a word — it stays as it is, and so
    // do the values below it (Express, MongoDB, v7.x).
    key: "settings.aboutBaileys",
    icon: "fa-brands fa-whatsapp text-success",
    value: "v7.x",
  },
  {
    key: "settings.aboutFramework",
    icon: "fa-brands fa-node-js text-lime-500",
    value: "Express",
  },
  {
    key: "settings.aboutDatabase",
    icon: "fa-solid fa-database text-info",
    value: "MongoDB",
  },
];

function About() {
  const { t } = useTranslation();

  return (
    <section className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
      <div className="card-body">
        <h2 className="card-title gap-2">
          <i className="fa-solid fa-circle-info text-primary" />
          {t("settings.aboutTitle")}
        </h2>
        <p className="text-base-content/70 mt-4">{t("settings.aboutBody")}</p>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
          {ABOUT_FACTS.map((fact) => (
            <div
              key={fact.key}
              className="stat rounded-lg bg-base-200/50 p-3 sm:p-4"
            >
              <div className="stat-title text-xs">{t(fact.key)}</div>
              <div className="stat-value text-lg flex items-center gap-2">
                <i className={fact.icon} />
                {fact.value}
              </div>
            </div>
          ))}
        </div>
        <p className="text-sm text-base-content/60 mt-4 text-center">
          🔒 {t("settings.aboutSelfHosted")}
        </p>
      </div>
    </section>
  );
}

function AccountRow({ icon, iconClass, name, detail, connected }) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-base-300 p-4">
      <div className="flex items-center gap-3">
        <i className={`${icon} text-2xl ${iconClass}`} />
        <div>
          <p className="font-semibold">{name}</p>
          <p className="text-xs text-base-content/60">{detail}</p>
        </div>
      </div>
      <span
        className={`badge gap-1 ${connected ? "badge-success" : "badge-ghost"}`}
      >
        <i
          className={`fa-solid ${connected ? "fa-circle-check" : "fa-circle-minus"}`}
        />
        {connected ? t("common.connected") : t("common.notConnected")}
      </span>
    </div>
  );
}

/**
 * Read-only summary. Connecting and disconnecting all happen on the
 * Connections page (`/session`) — WhatsApp pairing and both Telegram logins
 * live there together, so having a second, half-complete copy of the same
 * controls here was only ever a way to leave two views disagreeing.
 */
function ConnectedAccounts({ whatsAppSession }) {
  const { t } = useTranslation();
  const [telegram, setTelegram] = useState({ bot: false, personal: false });

  useEffect(() => {
    Promise.all([
      apiJson("/telegram").catch(() => null),
      apiJson("/telegram/user-session/status").catch(() => null),
    ]).then(([account, userStatus]) => {
      setTelegram({
        bot: Boolean(account?.account?.isActive),
        personal: Boolean(userStatus?.connected),
        botUsername: account?.account?.botUsername,
        personalName: userStatus?.username
          ? `@${userStatus.username}`
          : userStatus?.phoneNumber,
      });
    });
  }, []);

  return (
    <section className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
      <div className="card-body">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="card-title gap-2">
              <i className="fa-solid fa-link text-info" />
              {t("settings.connectedAccounts")}
            </h2>
            <p className="text-sm text-base-content/60">
              {t("settings.connectedAccountsHint")}
            </p>
          </div>
          <Link to="/session" className="btn btn-outline btn-sm gap-2">
            <i className="fa-solid fa-plug" />
            {t("settings.manageConnections")}
          </Link>
        </div>

        <div className="space-y-3">
          <AccountRow
            icon="fa-brands fa-whatsapp"
            iconClass="text-success"
            name="WhatsApp"
            connected={whatsAppSession.status === "connected"}
            detail={
              whatsAppSession.status === "connected"
                ? whatsAppSession.name ||
                  whatsAppSession.phoneNumber ||
                  t("common.connected")
                : t("settings.whatsAppRequired")
            }
          />
          <AccountRow
            icon="fa-brands fa-telegram"
            iconClass="text-info"
            name={t("telegramConnect.bot")}
            connected={telegram.bot}
            detail={
              telegram.bot
                ? `@${telegram.botUsername}`
                : t("settings.telegramBotHint")
            }
          />
          <AccountRow
            icon="fa-solid fa-user-shield"
            iconClass="text-info"
            name={t("telegramConnect.personal")}
            connected={telegram.personal}
            detail={
              telegram.personal
                ? telegram.personalName
                : t("settings.telegramPersonalHint")
            }
          />
        </div>
      </div>
    </section>
  );
}

export default function Settings() {
  const { t } = useTranslation();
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
  const [proxy, setProxy] = useState(null);

  useEffect(() => {
    api("/settings")
      .then((response) => response.json())
      .then((result) => {
        if (!result.success) throw new Error(result.error);
        setUser(result.data.user);
        setSecurity(result.data.securityStatus);
        setProxy(result.data.connectionProxy || null);
      })
      .catch((err) =>
        setPasswordResult({ success: false, message: err.message }),
      );
  }, []);

  async function changePassword(event) {
    event.preventDefault();
    if (next !== confirm) {
      setPasswordResult({
        success: false,
        message: t("settings.passwordsDoNotMatch"),
      });
      return;
    }
    if (next.length < 8) {
      setPasswordResult({
        success: false,
        message: t("settings.passwordTooShort", { count: 8 }),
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
      setPasswordResult({ success: false, message: t("common.genericError") });
    } finally {
      setLoading(false);
    }
  }

  async function changeUsername(event) {
    event.preventDefault();
    if (newUsername.length < 3) {
      setUsernameResult({
        success: false,
        message: t("settings.usernameTooShort", { count: 3 }),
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
      setUsernameResult({ success: false, message: t("common.genericError") });
    } finally {
      setUsernameLoading(false);
    }
  }

  const passwordChangedDays = security.passwordChangedAt
    ? Math.floor((Date.now() - new Date(security.passwordChangedAt)) / 864e5)
    : null;
  const passwordChangedLabel =
    passwordChangedDays === null
      ? t("common.never")
      : passwordChangedDays === 0
        ? t("settings.today")
        : passwordChangedDays === 1
          ? t("settings.yesterday")
          : t("settings.daysAgo", { count: passwordChangedDays });

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 sm:mb-8">
          <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
            <i className="fa-solid fa-gear text-primary" />
            {t("nav.settings")}
          </h1>
          <p className="text-base-content/60 mt-1">{t("settings.subtitle")}</p>
        </div>

        <div className="flex flex-col gap-8">
          <section className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
            <div className="card-body lg:grid lg:grid-cols-2 gap-8">
              <div>
                <h2 className="card-title gap-2 mb-2">
                  <i className="fa-solid fa-user-circle text-info" />
                  {t("settings.accountInformation")}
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
                        title={t("settings.changeUsername")}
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
                      {t("nav.administrator")}
                      {whatsAppSession.status === "connected" && (
                        <span className="ms-2 text-success">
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
                    {t("settings.securityStatus")}
                  </h3>
                  <div className="space-y-3 text-sm">
                    <Status
                      icon="fa-clock"
                      label={t("settings.lastLogin")}
                      value={
                        security.lastLogin
                          ? formatDateTime(security.lastLogin)
                          : t("common.never")
                      }
                    />
                    <Status
                      icon="fa-globe"
                      label={t("settings.lastLoginIp")}
                      value={security.lastLoginIp || t("settings.notAvailable")}
                      mono
                    />
                    <Status
                      icon="fa-key"
                      label={t("settings.passwordChanged")}
                      value={passwordChangedLabel}
                    />
                    <div className="flex items-center gap-3 p-2 bg-base-200/30 rounded-lg">
                      <i className="fa-solid fa-desktop text-success w-5" />
                      <span className="text-base-content/70">
                        {t("settings.activeSessions")}
                      </span>
                      <span className="badge badge-success badge-sm ms-auto">
                        {formatCount(security.activeSessions || 0)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <h2 className="card-title gap-2">
                  <i className="fa-solid fa-key text-warning" />
                  {t("settings.changePassword")}
                </h2>
                <form className="mt-4" onSubmit={changePassword}>
                  <PasswordInput
                    label={t("settings.currentPassword")}
                    value={current}
                    onChange={setCurrent}
                  />
                  <PasswordInput
                    label={t("settings.newPassword")}
                    value={next}
                    onChange={setNext}
                    minLength={8}
                  />
                  <PasswordInput
                    label={t("settings.confirmNewPassword")}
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
                          {t("settings.changePassword")}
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

          {proxy && <ConnectionProxySection data={proxy} onSaved={setProxy} />}

          <About />
        </div>

        <dialog
          ref={usernameModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <h3 className="font-bold text-lg flex items-center gap-2">
              <i className="fa-solid fa-user-pen text-primary" />
              {t("settings.changeUsername")}
            </h3>
            <p className="py-4 text-sm text-base-content/70">
              {t("settings.changeUsernameHint")}
            </p>
            <form onSubmit={changeUsername}>
              <div className="form-control">
                <label htmlFor="new-username" className="label">
                  <span>{t("settings.newUsername")}</span>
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
                label={t("settings.currentPassword")}
                value={usernamePassword}
                onChange={setUsernamePassword}
                placeholder={t("settings.confirmWithPassword")}
              />
              <Result result={usernameResult} />
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => usernameModal.current?.close()}
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={usernameLoading}
                >
                  {usernameLoading && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  {t("common.saveChanges")}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop
            modalRef={usernameModal}
            label={t("settings.closeUsernameForm")}
          />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
