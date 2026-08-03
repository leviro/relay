import { useCallback, useEffect, useRef, useState } from "react";
import ActionMenu from "../components/ActionMenu.jsx";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import ToastHost, { useToast } from "../components/Toast.jsx";
import { api, apiJson } from "../lib/api.js";
import {
  formatCount,
  formatDateTime,
  toDateTimeLocalValue,
} from "../lib/date.js";
import socket from "../lib/socket.js";

const TABS = [
  { key: "compose", label: "Compose", icon: "fa-paper-plane" },
  { key: "chats", label: "Chats", icon: "fa-comments" },
  { key: "links", label: "Links", icon: "fa-link" },
  { key: "messages", label: "Messages", icon: "fa-list-check" },
  { key: "personal", label: "My Account", icon: "fa-user" },
];

const USER_CHAT_TYPE_ICONS = {
  user: "fa-user",
  group: "fa-users",
  channel: "fa-bullhorn",
};

const DIRECTIONS = [
  { key: "wa_to_tg", label: "WhatsApp → Telegram" },
  { key: "tg_to_wa", label: "Telegram → WhatsApp" },
  { key: "both", label: "Two-way" },
];

const CHAT_TYPE_ICONS = {
  private: "fa-user",
  group: "fa-users",
  supergroup: "fa-users-rectangle",
  channel: "fa-bullhorn",
};

const STATUS_CLASSES = {
  pending: "badge-warning",
  scheduled: "badge-info",
  processing: "badge-primary",
  completed: "badge-success",
  failed: "badge-error",
  cancelled: "badge-ghost",
};

export default function Telegram() {
  const connectModal = useRef(null);
  const chatModal = useRef(null);
  const linkModal = useRef(null);
  const { confirm } = useAppDialog();
  const { toasts, notify, dismiss } = useToast();

  const [account, setAccount] = useState(null);
  const [chats, setChats] = useState([]);
  const [links, setLinks] = useState([]);
  const [messages, setMessages] = useState([]);
  const [stats, setStats] = useState({});
  const [waTargets, setWaTargets] = useState([]);
  const [tab, setTab] = useState("compose");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const [botToken, setBotToken] = useState("");
  const [chatIdentifier, setChatIdentifier] = useState("");

  const [composeChat, setComposeChat] = useState("");
  const [composeText, setComposeText] = useState("");
  const [composeSchedule, setComposeSchedule] = useState("");
  const [isScheduled, setIsScheduled] = useState(false);

  const [linkForm, setLinkForm] = useState({
    waJid: "",
    waLabel: "",
    telegramChatId: "",
    direction: "wa_to_tg",
    note: "",
  });

  // Personal account (MTProto) — a real Telegram user, separate from the bot.
  const [userStatus, setUserStatus] = useState({ connected: false });
  const [userChats, setUserChats] = useState([]);
  const [userBusy, setUserBusy] = useState(false);
  const [loginPhone, setLoginPhone] = useState("");
  const [loginCode, setLoginCode] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [passwordHint, setPasswordHint] = useState(null);
  const [userSendChat, setUserSendChat] = useState("");
  const [userSendText, setUserSendText] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await apiJson("/telegram");
      setAccount(data.account);
      setChats(data.chats || []);
      setLinks(data.links || []);
      setStats(data.stats || {});
      setError(null);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  const loadMessages = useCallback(async () => {
    try {
      const data = await apiJson("/telegram/messages");
      setMessages(data.messages || []);
      setStats(data.stats || {});
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  // WhatsApp targets for the link form come from the compose payload, which
  // already returns the filtered, sendable contacts/groups/channels.
  const loadWaTargets = useCallback(async () => {
    try {
      const data = await apiJson("/compose");
      const targets = [
        ...(data.contacts || []).map((c) => ({
          jid: c.jid,
          label: c.name || c.notify || c.jid,
          kind: "Contact",
        })),
        ...(data.groups || []).map((g) => ({
          jid: g.jid,
          label: g.name || g.subject || g.jid,
          kind: "Group",
        })),
        ...(data.channels || []).map((c) => ({
          jid: c.jid,
          label: c.name || c.jid,
          kind: "Channel",
        })),
      ];
      setWaTargets(targets);
    } catch {
      // WhatsApp may not be connected; links can still be typed by hand.
      setWaTargets([]);
    }
  }, []);

  useEffect(() => {
    load();
    loadWaTargets();
  }, [load, loadWaTargets]);

  useEffect(() => {
    if (tab === "messages") loadMessages();
  }, [tab, loadMessages]);

  const loadUserStatus = useCallback(async () => {
    try {
      const data = await apiJson("/telegram/user-session/status");
      setUserStatus(data);
      setPasswordHint(null);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  const loadUserChats = useCallback(async () => {
    try {
      const data = await apiJson("/telegram/user-session/chats");
      setUserChats(data.chats || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  useEffect(() => {
    if (tab === "personal") {
      loadUserStatus();
      loadUserChats();
    }
  }, [tab, loadUserStatus, loadUserChats]);

  useEffect(() => {
    socket.connect();
    const onSync = (data) => {
      notify(
        `Telegram sync: ${data.discovered} new chat(s), ${data.updated} updated`,
        "success",
      );
      load();
    };
    const onCompleted = () => loadMessages();
    const onFailed = (data) => {
      if (!data?.willRetry)
        notify(`Telegram send failed: ${data.error}`, "error");
      loadMessages();
    };
    const onUserSession = (data) => setUserStatus(data);
    socket.on("tg:sync", onSync);
    socket.on("tg:job:completed", onCompleted);
    socket.on("tg:job:failed", onFailed);
    socket.on("tgu:session", onUserSession);
    return () => {
      socket.off("tg:sync", onSync);
      socket.off("tg:job:completed", onCompleted);
      socket.off("tg:job:failed", onFailed);
      socket.off("tgu:session", onUserSession);
    };
  }, [load, loadMessages, notify]);

  async function mutate(path, options, successMessage) {
    setBusy(true);
    try {
      const response = await api(path, options);
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      notify(result.message || successMessage, "success");
      await load();
      return result.data;
    } catch (mutateError) {
      notify(mutateError.message, "error");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function connectBot(event) {
    event.preventDefault();
    const data = await mutate(
      "/telegram/connect",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ botToken }),
      },
      "Telegram connected",
    );
    if (data) {
      setBotToken("");
      connectModal.current?.close();
    }
  }

  async function disconnectBot() {
    const accepted = await confirm({
      title: "Disconnect Telegram?",
      message:
        "The stored bot token is deleted. Chats and link rules are kept, and " +
        "queued Telegram messages will retry once a bot is connected again.",
      confirmLabel: "Disconnect",
      tone: "danger",
    });
    if (!accepted) return;
    await mutate("/telegram/disconnect", { method: "POST" }, "Disconnected");
  }

  async function addChat(event) {
    event.preventDefault();
    const data = await mutate(
      "/telegram/chats",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: chatIdentifier }),
      },
      "Chat added",
    );
    if (data) {
      setChatIdentifier("");
      chatModal.current?.close();
    }
  }

  async function saveLink(event) {
    event.preventDefault();
    const chat = chats.find((c) => c.chatId === linkForm.telegramChatId);
    const target = waTargets.find((t) => t.jid === linkForm.waJid);
    const data = await mutate(
      "/telegram/links",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...linkForm,
          waLabel: target?.label || linkForm.waLabel || linkForm.waJid,
          telegramLabel: chat?.label,
        }),
      },
      "Link saved",
    );
    if (data) linkModal.current?.close();
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (!composeChat) {
      notify("Choose a chat first", "error");
      return;
    }
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append("chatId", composeChat);
      formData.append("type", "text");
      formData.append("text", composeText);
      if (isScheduled && composeSchedule) {
        formData.append("scheduleAt", new Date(composeSchedule).toISOString());
      }
      const response = await api("/telegram/send", {
        method: "POST",
        body: formData,
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      notify(result.message, "success");
      setComposeText("");
      setComposeSchedule("");
      setIsScheduled(false);
      await loadMessages();
    } catch (sendError) {
      notify(sendError.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function userMutate(path, options, successMessage) {
    setUserBusy(true);
    try {
      const response = await api(path, options);
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      if (successMessage) notify(result.message || successMessage, "success");
      return result.data;
    } catch (mutateError) {
      notify(mutateError.message, "error");
      return null;
    } finally {
      setUserBusy(false);
    }
  }

  async function startUserLogin(event) {
    event.preventDefault();
    const data = await userMutate(
      "/telegram/user-session/login/start",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumber: loginPhone }),
      },
      "Code sent",
    );
    if (data)
      setUserStatus({
        connected: false,
        pending: true,
        phoneNumber: loginPhone,
      });
  }

  async function submitUserCode(event) {
    event.preventDefault();
    const data = await userMutate(
      "/telegram/user-session/login/code",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: loginCode }),
      },
      "Connected",
    );
    if (!data) return;
    setLoginCode("");
    if (data.needsPassword) {
      setPasswordHint(data.hint || null);
      return;
    }
    setLoginPhone("");
    setUserStatus(data);
    await loadUserChats();
  }

  async function submitUserPassword(event) {
    event.preventDefault();
    const data = await userMutate(
      "/telegram/user-session/login/password",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: loginPassword }),
      },
      "Connected",
    );
    if (!data) return;
    setLoginPassword("");
    setLoginPhone("");
    setPasswordHint(null);
    setUserStatus(data);
    await loadUserChats();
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
    const data = await userMutate(
      "/telegram/user-session/logout",
      { method: "POST" },
      "Disconnected",
    );
    if (data !== null) {
      setUserStatus({ connected: false });
      setUserChats([]);
    }
  }

  async function syncUserChats() {
    const data = await userMutate(
      "/telegram/user-session/sync",
      { method: "POST" },
      null,
    );
    if (data) {
      notify(`Synced ${data.count} chats`, "success");
      await loadUserChats();
    }
  }

  async function sendAsUser(event) {
    event.preventDefault();
    if (!userSendChat) {
      notify("Choose a chat first", "error");
      return;
    }
    const formData = new FormData();
    formData.append("chatId", userSendChat);
    formData.append("text", userSendText);
    const data = await userMutate(
      "/telegram/user-session/send",
      { method: "POST", body: formData },
      "Sent",
    );
    if (data) setUserSendText("");
  }

  const connected = account?.isActive;

  return (
    <DashboardLayout>
      <ToastHost toasts={toasts} onDismiss={dismiss} />
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-brands fa-telegram text-info" />
              Telegram
            </h1>
            <p className="mt-1 text-base-content/60">
              Send and schedule Telegram messages, and mirror them to and from
              WhatsApp.
            </p>
          </div>
          {connected ? (
            <div className="flex items-center gap-2">
              <span className="badge badge-success gap-1">
                <i className="fa-solid fa-circle-check" />@{account.botUsername}
              </span>
              <button
                type="button"
                className="btn btn-outline btn-sm gap-2"
                onClick={() =>
                  mutate("/telegram/sync", { method: "POST" }, "Sync queued")
                }
                disabled={busy}
              >
                <i className="fa-solid fa-rotate" />
                Sync chats
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm text-error"
                onClick={disconnectBot}
              >
                Disconnect
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-info gap-2"
              onClick={() => connectModal.current?.showModal()}
            >
              <i className="fa-brands fa-telegram" />
              Connect bot
            </button>
          )}
        </div>

        {error && (
          <div className="alert alert-error mb-4">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
          </div>
        )}

        {!connected && (
          <div className="alert alert-info mb-6">
            <i className="fa-solid fa-circle-info" />
            <div>
              <p className="font-medium">Telegram is not connected</p>
              <p className="text-sm">
                Create a bot with{" "}
                <a
                  href="https://t.me/BotFather"
                  target="_blank"
                  rel="noreferrer"
                  className="link"
                >
                  @BotFather
                </a>{" "}
                and paste its token. Link rules and scheduled messages are kept
                while disconnected.
              </p>
            </div>
          </div>
        )}

        <div className="tabs tabs-box mb-4">
          {TABS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className={`tab gap-2 ${tab === entry.key ? "tab-active" : ""}`}
              onClick={() => setTab(entry.key)}
            >
              <i className={`fa-solid ${entry.icon}`} />
              {entry.label}
            </button>
          ))}
        </div>

        {tab === "compose" && (
          <div className="card border border-base-200 bg-base-100 shadow">
            <div className="card-body">
              <form onSubmit={sendMessage} className="space-y-4">
                <div className="form-control">
                  <label htmlFor="tg-chat" className="label py-0">
                    <span className="text-sm">Chat</span>
                  </label>
                  <select
                    id="tg-chat"
                    className="select w-full"
                    value={composeChat}
                    onChange={(event) => setComposeChat(event.target.value)}
                  >
                    <option value="">Choose a chat…</option>
                    {chats
                      .filter((chat) => chat.canPost && chat.isActive)
                      .map((chat) => (
                        <option key={chat.chatId} value={chat.chatId}>
                          {chat.label} ({chat.type})
                        </option>
                      ))}
                  </select>
                </div>

                <MarkdownEditor
                  value={composeText}
                  onChange={setComposeText}
                  label="Message"
                  platform="telegram"
                  rows={8}
                />

                <div className="flex flex-wrap items-center gap-3">
                  <label className="label cursor-pointer justify-start gap-2">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm"
                      checked={isScheduled}
                      onChange={(event) => {
                        setIsScheduled(event.target.checked);
                        if (event.target.checked && !composeSchedule) {
                          setComposeSchedule(toDateTimeLocalValue(new Date()));
                        }
                      }}
                    />
                    <span className="text-sm">Schedule for later</span>
                  </label>
                  {isScheduled && (
                    <input
                      type="datetime-local"
                      className="input"
                      value={composeSchedule}
                      min={toDateTimeLocalValue(new Date())}
                      onChange={(event) =>
                        setComposeSchedule(event.target.value)
                      }
                    />
                  )}
                </div>

                {links.some(
                  (link) =>
                    link.telegramChatId === composeChat &&
                    link.mirrorsToWhatsApp &&
                    link.enabled,
                ) && (
                  <div className="alert alert-info text-sm">
                    <i className="fa-solid fa-link" />
                    <span>
                      This chat is linked — the message will also be sent to the
                      linked WhatsApp target(s).
                    </span>
                  </div>
                )}

                <button
                  type="submit"
                  className="btn btn-info gap-2"
                  disabled={busy || !connected || !composeChat || !composeText}
                >
                  {busy && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  <i className="fa-solid fa-paper-plane" />
                  {isScheduled ? "Schedule" : "Send"}
                </button>
              </form>
            </div>
          </div>
        )}

        {tab === "chats" && (
          <div className="card border border-base-200 bg-base-100 shadow">
            <div className="card-body">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="card-title text-lg">Chats</h2>
                  <p className="text-xs text-base-content/60">
                    A bot cannot list its own chats. One appears here after
                    someone messages the bot, or after the bot is added to a
                    group or channel and you run “Sync chats”. You can also add
                    one by id or @username.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm gap-2"
                  disabled={!connected}
                  onClick={() => chatModal.current?.showModal()}
                >
                  <i className="fa-solid fa-plus" />
                  Add chat
                </button>
              </div>

              <DataTable
                columns={["Chat", "Type", "Members", "Added", "Actions"]}
                empty={chats.length === 0}
                emptyIcon="fa-comments"
                emptyText="No Telegram chats yet"
                containerClassName="overflow-x-auto w-full"
                tableClassName="table table-zebra w-full"
              >
                {chats.map((chat) => (
                  <tr key={chat.chatId} className="hover">
                    <td>
                      <div className="flex items-center gap-2">
                        <i
                          className={`fa-solid ${CHAT_TYPE_ICONS[chat.type] || "fa-comment"} text-info`}
                        />
                        <div>
                          <p className="font-medium">{chat.label}</p>
                          <p className="font-mono text-xs opacity-60">
                            {chat.chatId}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-ghost badge-sm">
                        {chat.type}
                      </span>
                    </td>
                    <td>
                      {chat.memberCount ? formatCount(chat.memberCount) : "—"}
                    </td>
                    <td className="text-sm">
                      {formatDateTime(chat.createdAt)}
                    </td>
                    <td>
                      <ActionMenu
                        label={`Actions for ${chat.label}`}
                        buttonClassName="btn btn-ghost btn-xs btn-square"
                        menuClassName="w-44"
                      >
                        <li>
                          <button
                            type="button"
                            className="gap-2"
                            onClick={() => {
                              setLinkForm((current) => ({
                                ...current,
                                telegramChatId: chat.chatId,
                              }));
                              linkModal.current?.showModal();
                            }}
                          >
                            <i className="fa-solid fa-link" />
                            Link to WhatsApp
                          </button>
                        </li>
                        <li>
                          <button
                            type="button"
                            className="gap-2 text-error"
                            onClick={() =>
                              mutate(
                                `/telegram/chats/${encodeURIComponent(chat.chatId)}`,
                                { method: "DELETE" },
                                "Chat removed",
                              )
                            }
                          >
                            <i className="fa-solid fa-trash" />
                            Remove
                          </button>
                        </li>
                      </ActionMenu>
                    </td>
                  </tr>
                ))}
              </DataTable>
            </div>
          </div>
        )}

        {tab === "links" && (
          <div className="card border border-base-200 bg-base-100 shadow">
            <div className="card-body">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="card-title text-lg">Mirroring rules</h2>
                  <p className="text-xs text-base-content/60">
                    One rule per pair. Add several rules to fan one WhatsApp
                    target out to multiple Telegram chats, and vice versa.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm gap-2"
                  onClick={() => linkModal.current?.showModal()}
                >
                  <i className="fa-solid fa-plus" />
                  Add link
                </button>
              </div>

              <DataTable
                columns={[
                  "WhatsApp",
                  "Direction",
                  "Telegram",
                  "Mirrored",
                  "Actions",
                ]}
                empty={links.length === 0}
                emptyIcon="fa-link"
                emptyText="No links yet"
                containerClassName="overflow-x-auto w-full"
                tableClassName="table table-zebra w-full"
              >
                {links.map((link) => (
                  <tr key={link.id} className="hover">
                    <td>
                      <p className="font-medium">{link.waLabel}</p>
                      <p className="font-mono text-xs opacity-60">
                        {link.waJid}
                      </p>
                    </td>
                    <td>
                      <span className="badge badge-outline badge-sm">
                        {link.directionLabel}
                      </span>
                    </td>
                    <td>
                      <p className="font-medium">{link.telegramLabel}</p>
                      <p className="font-mono text-xs opacity-60">
                        {link.telegramChatId}
                      </p>
                    </td>
                    <td className="text-sm">
                      {link.mirroredCount > 0 ? (
                        <>
                          {formatCount(link.mirroredCount)}×
                          <span className="block text-xs opacity-60">
                            {formatDateTime(link.lastMirroredAt)}
                          </span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="toggle toggle-sm"
                          checked={link.enabled}
                          aria-label={`${link.enabled ? "Disable" : "Enable"} link`}
                          onChange={() =>
                            mutate(
                              `/telegram/links/${link.id}`,
                              {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  enabled: !link.enabled,
                                }),
                              },
                              "Link updated",
                            )
                          }
                        />
                        <ActionMenu
                          label="Link actions"
                          buttonClassName="btn btn-ghost btn-xs btn-square"
                          menuClassName="w-40"
                        >
                          <li>
                            <button
                              type="button"
                              className="gap-2 text-error"
                              onClick={() =>
                                mutate(
                                  `/telegram/links/${link.id}`,
                                  { method: "DELETE" },
                                  "Link removed",
                                )
                              }
                            >
                              <i className="fa-solid fa-trash" />
                              Remove
                            </button>
                          </li>
                        </ActionMenu>
                      </div>
                    </td>
                  </tr>
                ))}
              </DataTable>
            </div>
          </div>
        )}

        {tab === "messages" && (
          <div className="card border border-base-200 bg-base-100 shadow">
            <div className="card-body">
              <div className="mb-2 flex flex-wrap gap-2">
                {["completed", "scheduled", "pending", "failed"].map((key) => (
                  <span key={key} className="badge badge-ghost gap-1">
                    {key}: {stats[key] ?? 0}
                  </span>
                ))}
              </div>
              <DataTable
                columns={["Chat", "Message", "Status", "Scheduled", "Actions"]}
                empty={messages.length === 0}
                emptyIcon="fa-paper-plane"
                emptyText="No Telegram messages yet"
                containerClassName="overflow-x-auto w-full"
                tableClassName="table table-zebra w-full"
              >
                {messages.map((message) => (
                  <tr key={message.jobId} className="hover">
                    <td>
                      <p className="font-medium">{message.chatLabel}</p>
                      {message.isMirrored && (
                        <span className="badge badge-info badge-xs gap-1">
                          <i className="fa-solid fa-link" />
                          mirrored
                        </span>
                      )}
                    </td>
                    <td className="max-w-[280px] truncate text-sm">
                      {message.text || message.caption || `(${message.type})`}
                    </td>
                    <td>
                      <span
                        className={`badge badge-sm ${STATUS_CLASSES[message.status] || ""}`}
                      >
                        {message.status}
                      </span>
                      {message.lastError && (
                        <p className="mt-1 max-w-[220px] truncate text-xs text-error">
                          {message.lastError}
                        </p>
                      )}
                    </td>
                    <td className="text-sm">
                      {message.scheduleAt
                        ? formatDateTime(message.scheduleAt)
                        : "—"}
                    </td>
                    <td>
                      {["pending", "scheduled"].includes(message.status) && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs text-error"
                          onClick={async () => {
                            await mutate(
                              `/telegram/messages/${message.jobId}/cancel`,
                              { method: "POST" },
                              "Message cancelled",
                            );
                            await loadMessages();
                          }}
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </DataTable>
            </div>
          </div>
        )}

        {tab === "personal" && (
          <div className="space-y-6">
            <div className="card border border-base-200 bg-base-100 shadow">
              <div className="card-body">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="card-title text-lg">Personal account</h2>
                    <p className="text-xs text-base-content/60">
                      Log in with a real Telegram account (phone number, not a
                      bot) to see and send to its actual chats — a bot cannot do
                      either.
                    </p>
                  </div>
                  {userStatus.connected && (
                    <div className="flex items-center gap-2">
                      <span className="badge badge-success gap-1">
                        <i className="fa-solid fa-circle-check" />
                        {userStatus.username
                          ? `@${userStatus.username}`
                          : userStatus.phoneNumber || "Connected"}
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm gap-2"
                        onClick={syncUserChats}
                        disabled={userBusy}
                      >
                        <i className="fa-solid fa-rotate" />
                        Sync chats
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm text-error"
                        onClick={logoutUserSession}
                      >
                        Disconnect
                      </button>
                    </div>
                  )}
                </div>

                {!userStatus.connected && (
                  <div className="max-w-md">
                    {!userStatus.pending && !passwordHint && (
                      <form onSubmit={startUserLogin} className="space-y-3">
                        <div className="form-control">
                          <label htmlFor="tgu-phone" className="label py-0">
                            <span className="text-sm">Phone number</span>
                          </label>
                          <input
                            id="tgu-phone"
                            type="tel"
                            className="input w-full"
                            placeholder="+201234567890"
                            value={loginPhone}
                            onChange={(event) =>
                              setLoginPhone(event.target.value)
                            }
                            required
                          />
                        </div>
                        <button
                          type="submit"
                          className="btn btn-info gap-2"
                          disabled={userBusy || !loginPhone}
                        >
                          {userBusy && (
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
                          <span className="font-medium">
                            {userStatus.phoneNumber}
                          </span>
                          .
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
                            className="btn btn-info gap-2"
                            disabled={userBusy || !loginCode}
                          >
                            {userBusy && (
                              <span className="loading loading-spinner loading-xs" />
                            )}
                            Verify code
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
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
                          onChange={(event) =>
                            setLoginPassword(event.target.value)
                          }
                          required
                        />
                        <button
                          type="submit"
                          className="btn btn-info gap-2"
                          disabled={userBusy || !loginPassword}
                        >
                          {userBusy && (
                            <span className="loading loading-spinner loading-xs" />
                          )}
                          Verify password
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </div>

            {userStatus.connected && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="card border border-base-200 bg-base-100 shadow">
                  <div className="card-body">
                    <h2 className="card-title text-lg">Your chats</h2>
                    <p className="mb-2 text-xs text-base-content/60">
                      The account's real dialog list. Run "Sync chats" after
                      connecting, or whenever a new chat should appear.
                    </p>
                    <DataTable
                      columns={["Chat", "Type", "Unread"]}
                      empty={userChats.length === 0}
                      emptyIcon="fa-comments"
                      emptyText="No chats synced yet"
                      containerClassName="overflow-x-auto w-full max-h-96 overflow-y-auto"
                      tableClassName="table table-zebra w-full"
                    >
                      {userChats.map((chat) => (
                        <tr
                          key={chat.chatId}
                          className={`hover cursor-pointer ${userSendChat === chat.chatId ? "bg-base-200" : ""}`}
                          onClick={() => setUserSendChat(chat.chatId)}
                        >
                          <td>
                            <div className="flex items-center gap-2">
                              <i
                                className={`fa-solid ${USER_CHAT_TYPE_ICONS[chat.type] || "fa-comment"} text-info`}
                              />
                              {chat.label}
                            </div>
                          </td>
                          <td>
                            <span className="badge badge-ghost badge-sm">
                              {chat.type}
                            </span>
                          </td>
                          <td>
                            {chat.unreadCount > 0 ? (
                              <span className="badge badge-primary badge-sm">
                                {chat.unreadCount}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </DataTable>
                  </div>
                </div>

                <div className="card border border-base-200 bg-base-100 shadow">
                  <div className="card-body">
                    <h2 className="card-title text-lg">Send as yourself</h2>
                    <p className="mb-2 text-xs text-base-content/60">
                      Click a chat on the left, then send — this goes out from
                      your real account, immediately.
                    </p>
                    <form onSubmit={sendAsUser} className="space-y-3">
                      <select
                        className="select w-full"
                        value={userSendChat}
                        onChange={(event) =>
                          setUserSendChat(event.target.value)
                        }
                      >
                        <option value="">Choose a chat…</option>
                        {userChats.map((chat) => (
                          <option key={chat.chatId} value={chat.chatId}>
                            {chat.label} ({chat.type})
                          </option>
                        ))}
                      </select>
                      <MarkdownEditor
                        value={userSendText}
                        onChange={setUserSendText}
                        label="Message"
                        platform="telegram"
                        rows={6}
                      />
                      <button
                        type="submit"
                        className="btn btn-info gap-2"
                        disabled={userBusy || !userSendChat || !userSendText}
                      >
                        {userBusy && (
                          <span className="loading loading-spinner loading-xs" />
                        )}
                        <i className="fa-solid fa-paper-plane" />
                        Send
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <dialog
          ref={connectModal}
          className="modal modal-bottom sm:modal-middle"
        >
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
                , run <code>/newbot</code>, and paste the token it gives you.
                The token is verified before it is stored, and is never shown
                again afterwards.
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
                <button type="submit" className="btn btn-info" disabled={busy}>
                  {busy && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  Connect
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop modalRef={connectModal} label="Close connect form" />
        </dialog>

        <dialog ref={chatModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box">
            <form onSubmit={addChat}>
              <h3 className="mb-2 text-lg font-bold">Add a chat</h3>
              <p className="mb-4 text-sm text-base-content/60">
                Enter a numeric chat id or a public{" "}
                <code>@channelusername</code>. The bot must already be a member
                (and, for channels, an admin) — Telegram will reject the lookup
                otherwise.
              </p>
              <input
                className="input w-full"
                placeholder="@mychannel or -1001234567890"
                value={chatIdentifier}
                onChange={(event) => setChatIdentifier(event.target.value)}
                required
              />
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => chatModal.current?.close()}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-info" disabled={busy}>
                  Add
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop modalRef={chatModal} label="Close add chat form" />
        </dialog>

        <dialog ref={linkModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box">
            <form onSubmit={saveLink}>
              <h3 className="mb-4 text-lg font-bold">Link a chat</h3>

              <div className="form-control mb-3">
                <label htmlFor="link-wa" className="label py-0">
                  <span className="text-sm">WhatsApp target</span>
                </label>
                <select
                  id="link-wa"
                  className="select w-full"
                  value={linkForm.waJid}
                  onChange={(event) =>
                    setLinkForm({ ...linkForm, waJid: event.target.value })
                  }
                  required
                >
                  <option value="">Choose…</option>
                  {waTargets.map((target) => (
                    <option key={target.jid} value={target.jid}>
                      {target.kind}: {target.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-control mb-3">
                <label htmlFor="link-tg" className="label py-0">
                  <span className="text-sm">Telegram chat</span>
                </label>
                <select
                  id="link-tg"
                  className="select w-full"
                  value={linkForm.telegramChatId}
                  onChange={(event) =>
                    setLinkForm({
                      ...linkForm,
                      telegramChatId: event.target.value,
                    })
                  }
                  required
                >
                  <option value="">Choose…</option>
                  {chats.map((chat) => (
                    <option key={chat.chatId} value={chat.chatId}>
                      {chat.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-control mb-3">
                <label htmlFor="link-direction" className="label py-0">
                  <span className="text-sm">Direction</span>
                </label>
                <select
                  id="link-direction"
                  className="select w-full"
                  value={linkForm.direction}
                  onChange={(event) =>
                    setLinkForm({ ...linkForm, direction: event.target.value })
                  }
                >
                  {DIRECTIONS.map((entry) => (
                    <option key={entry.key} value={entry.key}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </div>

              <input
                className="input w-full"
                placeholder="Note (optional)"
                value={linkForm.note}
                onChange={(event) =>
                  setLinkForm({ ...linkForm, note: event.target.value })
                }
              />

              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => linkModal.current?.close()}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-info" disabled={busy}>
                  Save link
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop modalRef={linkModal} label="Close link form" />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
