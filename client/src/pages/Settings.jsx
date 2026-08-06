import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import DashboardLayout from "../components/DashboardLayout.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import { useToast } from "../components/Toast.jsx";
import WhatsAppAvatar from "../components/WhatsAppAvatar.jsx";
import useWhatsAppSession from "../hooks/useWhatsAppSession.js";
import { api, apiJson } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { installPack, isPackInstalled, removePack } from "../lib/emojiPack.js";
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

/**
 * The optional full emoji pack.
 *
 * Off by default, and the file is genuinely not requested until this button is
 * pressed — it is a static asset nothing in the bundle imports, so opening the
 * dashboard never pays for it. Once installed it lives in IndexedDB, so it
 * costs one download rather than one per visit, and removing it is a real
 * delete rather than a flag that leaves the data behind.
 */
function EmojiPackCard() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [installed, setInstalled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    isPackInstalled().then(setInstalled);
  }, []);

  async function toggle() {
    setBusy(true);
    try {
      if (installed) {
        await removePack();
        setInstalled(false);
        notify(t("settings.emojiPackRemoved"), "success");
      } else {
        setProgress(0);
        const { bytes } = await installPack((loaded, total) => {
          if (total) setProgress(Math.round((loaded / total) * 100));
        });
        setInstalled(true);
        notify(
          t("settings.emojiPackInstalled", {
            size: `${Math.max(1, Math.round(bytes / 1024))} KB`,
          }),
          "success",
        );
      }
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy(false);
      setProgress(0);
    }
  }

  return (
    <section className="card bg-base-100 shadow-xl card-hover animate-fade-in-up">
      <div className="card-body">
        <h2 className="card-title gap-2">
          <i className="fa-regular fa-face-smile text-warning" />
          {t("settings.emojiPack")}
        </h2>
        <p className="text-sm text-base-content/60">
          {t("settings.emojiPackHint")}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={`btn btn-sm gap-2 ${installed ? "btn-outline btn-error" : "btn-primary"}`}
            disabled={busy}
            onClick={toggle}
          >
            {busy ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              <i
                className={`fa-solid ${installed ? "fa-trash" : "fa-download"}`}
              />
            )}
            {installed
              ? t("settings.emojiPackRemove")
              : t("settings.emojiPackDownload")}
          </button>

          {busy && progress > 0 && (
            <progress
              className="progress progress-primary w-40"
              value={progress}
              max="100"
            />
          )}

          <span
            className={`badge badge-sm ${installed ? "badge-success" : "badge-ghost"}`}
          >
            {installed
              ? t("settings.emojiPackActive")
              : t("settings.emojiPackBuiltIn")}
          </span>
        </div>

        <EmojiFontPicker />
      </div>
    </section>
  );
}

/**
 * Which emoji set the interface draws with.
 *
 * Separate from the emoji *pack* above: that decides how many emoji exist,
 * this decides what they look like. Only sets this installation actually ships
 * are offered, and each carries its licence and credit — Twemoji and OpenMoji
 * are CC-BY and CC BY-SA, which require attribution wherever they are used.
 */
function EmojiFontPicker() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [fonts, setFonts] = useState([]);
  const [active, setActive] = useState(null);
  const [busy, setBusy] = useState(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    availableFonts().then(setFonts);
    installedFontKey().then(setActive);
  }, []);

  async function choose(font) {
    setBusy(font?.key ?? SYSTEM_FONT);
    try {
      if (!font) {
        await removeFont();
        setActive(null);
        notify(t("settings.emojiStyleSystemSet"), "success");
      } else {
        setProgress(0);
        await installFont(font, (loaded, total) => {
          if (total) setProgress(Math.round((loaded / total) * 100));
        });
        setActive(font.key);
        notify(t("settings.emojiStyleSet", { style: font.name }), "success");
      }
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy(null);
      setProgress(0);
    }
  }

  if (fonts.length === 0) return null;
  const activeFont = fonts.find((font) => font.key === active) ?? null;

  return (
    <div className="mt-6 border-t border-base-200 pt-4">
      <p className="text-sm font-medium">{t("settings.emojiStyle")}</p>
      <p className="mt-1 text-sm text-base-content/60">
        {t("settings.emojiStyleHint")}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={`btn btn-sm ${active === null ? "btn-primary" : "btn-outline"}`}
          disabled={Boolean(busy)}
          onClick={() => choose(null)}
        >
          {busy === SYSTEM_FONT && (
            <span className="loading loading-spinner loading-xs" />
          )}
          {t("settings.emojiStyleName.system")}
        </button>

        {fonts.map((font) => (
          <button
            key={font.key}
            type="button"
            className={`btn btn-sm gap-2 ${active === font.key ? "btn-primary" : "btn-outline"}`}
            disabled={Boolean(busy)}
            onClick={() => choose(font)}
          >
            {busy === font.key && (
              <span className="loading loading-spinner loading-xs" />
            )}
            {font.name}
            <span className="badge badge-xs">
              {Math.round(font.bytes / (1024 * 1024))} MB
            </span>
          </button>
        ))}

        {busy && progress > 0 && (
          <progress
            className="progress progress-primary w-40"
            value={progress}
            max="100"
          />
        )}
      </div>

      {/* Attribution is a licence condition for Twemoji (CC-BY) and OpenMoji
          (CC BY-SA), not a nicety — it has to be visible wherever the artwork
          is, which for a resold product means in the product. */}
      {activeFont && (
        <p className="mt-3 text-xs text-base-content/50">
          {activeFont.name} — {activeFont.licence}, {activeFont.credit}{" "}
          <a
            href={activeFont.url}
            target="_blank"
            rel="noreferrer noopener"
            className="link"
          >
            {activeFont.url}
          </a>
        </p>
      )}

      <p className="mt-2 text-xs text-base-content/50">
        {t("settings.emojiStyleScope")}
      </p>
    </div>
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

          <EmojiPackCard />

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
