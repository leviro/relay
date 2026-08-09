import { useCallback, useEffect, useRef, useState } from "react";
import { api, apiJson } from "../lib/api.js";
import { useTranslation } from "../lib/i18n.jsx";
import socket from "../lib/socket.js";
import { useAppDialog } from "./AppDialog.jsx";
import ModalBackdrop from "./ModalBackdrop.jsx";

/**
 * Both Telegram identities the app can send from, side by side:
 *
 *  - a **bot**, authenticated by a token from @BotFather. Unattended and
 *    queue-friendly, but a bot can only reach chats it has been added to.
 *  - a **personal account**, authenticated by a real phone-number login over
 *    MTProto. Sees the account's actual dialog list.
 *
 * They are two different credentials with two different login flows, so they
 * get one card each — but they live in the same component because "connect
 * Telegram" is one job from the user's point of view, and both of them sit
 * next to WhatsApp's QR pairing on the Connections page.
 *
 * The personal-account login runs through the worker (that's where the MTProto
 * client lives), so its progress arrives on the `tgu:session` socket event as
 * well as in the POST responses.
 */
export default function TelegramConnection() {
  const { t } = useTranslation();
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

  // The worker owns the MTProto client, so a session that drops (or resumes on
  // worker restart) is announced rather than polled for.
  useEffect(() => {
    socket.connect();
    const onUserSession = (data) => {
      if (data) setUserStatus(data);
    };
    socket.on("tgu:session", onUserSession);
    return () => socket.off("tgu:session", onUserSession);
  }, []);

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
      title: t("telegramConnect.disconnectBotTitle"),
      message: t("telegramConnect.disconnectBotBody"),
      confirmLabel: t("common.disconnect"),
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
      title: t("telegramConnect.disconnectAccountTitle"),
      message: t("telegramConnect.disconnectAccountBody"),
      confirmLabel: t("common.disconnect"),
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
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            aria-label={t("common.dismissError")}
            onClick={() => setError(null)}
          >
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
      )}

      {/* Bot */}
      <div className="rounded-lg border border-base-300 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <i className="fa-brands fa-telegram text-2xl text-info" />
            <div>
              <p className="font-semibold">{t("telegramConnect.bot")}</p>
              <p className="text-xs text-base-content/60">
                {botConnected
                  ? t("telegramConnect.connectedAs", {
                      handle: `@${account.botUsername}`,
                    })
                  : t("telegramConnect.botHint")}
              </p>
            </div>
          </div>
          {botConnected ? (
            <div className="flex items-center gap-2">
              <span className="badge badge-success gap-1">
                <i className="fa-solid fa-circle-check" />
                {t("common.connected")}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm text-error"
                onClick={disconnectBot}
                disabled={botBusy}
              >
                {t("common.disconnect")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-info btn-sm gap-2"
              onClick={() => connectModal.current?.showModal()}
            >
              <i className="fa-brands fa-telegram" />
              {t("telegramConnect.connectBot")}
            </button>
          )}
        </div>
      </div>

      {/* Personal account */}
      <div className="rounded-lg border border-base-300 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <i className="fa-solid fa-user-shield text-2xl text-info" />
            <div>
              <p className="font-semibold">{t("telegramConnect.personal")}</p>
              <p className="text-xs text-base-content/60">
                {!personalAvailable
                  ? t("telegramConnect.personalUnavailable")
                  : userStatus.connected
                    ? t("telegramConnect.connectedAs", {
                        handle: userStatus.username
                          ? `@${userStatus.username}`
                          : userStatus.phoneNumber,
                      })
                    : t("telegramConnect.personalHint")}
              </p>
            </div>
          </div>
          {personalAvailable && userStatus.connected && (
            <div className="flex items-center gap-2">
              <span className="badge badge-success gap-1">
                <i className="fa-solid fa-circle-check" />
                {t("common.connected")}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm text-error"
                onClick={logoutUserSession}
                disabled={personalBusy}
              >
                {t("common.disconnect")}
              </button>
            </div>
          )}
        </div>

        {personalAvailable && !userStatus.connected && (
          <div className="mt-4 max-w-sm">
            {!userStatus.pending && passwordHint === null && (
              <form onSubmit={startUserLogin} className="space-y-3">
                <input
                  autoComplete="tel"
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
                  {t("telegramConnect.sendCode")}
                </button>
              </form>
            )}

            {userStatus.pending && passwordHint === null && (
              <form onSubmit={submitUserCode} className="space-y-3">
                <p className="text-sm text-base-content/70">
                  {t("telegramConnect.codeSentTo")}{" "}
                  <span className="font-medium" dir="ltr">
                    {userStatus.phoneNumber}
                  </span>
                </p>
                <input
                  autoComplete="off"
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
                    {t("telegramConnect.verifyCode")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setUserStatus({ connected: false });
                      setLoginCode("");
                    }}
                  >
                    {t("telegramConnect.startOver")}
                  </button>
                </div>
              </form>
            )}

            {passwordHint !== null && (
              <form onSubmit={submitUserPassword} className="space-y-3">
                <p className="text-sm text-base-content/70">
                  {t("telegramConnect.twoFactor")}
                  {passwordHint
                    ? ` ${t("telegramConnect.passwordHint", { hint: passwordHint })}`
                    : ""}
                </p>
                <input
                  autoComplete="off"
                  type="password"
                  className="input w-full"
                  placeholder={t("telegramConnect.twoFactorPassword")}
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
                  {t("telegramConnect.verifyPassword")}
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      <dialog ref={connectModal} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box">
          <form onSubmit={connectBot}>
            <h3 className="mb-2 text-lg font-bold">
              {t("telegramConnect.dialogTitle")}
            </h3>
            <p className="mb-4 text-sm text-base-content/60">
              {t("telegramConnect.dialogBodyBefore")}{" "}
              <a
                href="https://t.me/BotFather"
                target="_blank"
                rel="noreferrer"
                className="link"
              >
                @BotFather
              </a>{" "}
              {t("telegramConnect.dialogBodyAfter")}
            </p>
            <input
              autoComplete="off"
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
                {t("common.cancel")}
              </button>
              <button type="submit" className="btn btn-info" disabled={botBusy}>
                {botBusy && (
                  <span className="loading loading-spinner loading-xs" />
                )}
                {t("common.connect")}
              </button>
            </div>
          </form>
        </div>
        <ModalBackdrop
          modalRef={connectModal}
          label={t("telegramConnect.closeDialog")}
        />
      </dialog>
    </div>
  );
}
