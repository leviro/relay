import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import ActionMenu from "../components/ActionMenu.jsx";
import ConnectionGate from "../components/ConnectionGate.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import {
  CLICKABLE_ROW_CLASS,
  DetailFacts,
  DetailRow,
  DetailsDialog,
  DetailText,
  rowClickProps,
} from "../components/DetailsModal.jsx";
import JobDetails from "../components/JobDetails.jsx";
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import SearchableSelect from "../components/SearchableSelect.jsx";
import { useToast } from "../components/Toast.jsx";
import { api, apiJson } from "../lib/api.js";
import {
  formatCount,
  formatDateTime,
  toDateTimeLocalValue,
} from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import socket from "../lib/socket.js";

const TABS = [
  { key: "compose", labelKey: "nav.compose", icon: "fa-paper-plane" },
  { key: "chats", labelKey: "campaign.chats", icon: "fa-comments" },
  { key: "links", labelKey: "telegram.links", icon: "fa-link" },
  { key: "messages", labelKey: "telegram.messages", icon: "fa-list-check" },
];

const USER_CHAT_TYPE_ICONS = {
  user: "fa-user",
  group: "fa-users",
  channel: "fa-bullhorn",
};

/** Filter-chip definitions for the bot's chat directory (type is authoritative there). */
const CHAT_FILTERS = [
  { key: "all", labelKey: "common.all", icon: "fa-list" },
  {
    key: "private",
    labelKey: "telegram.private",
    icon: "fa-user",
    types: ["private"],
  },
  {
    key: "group",
    labelKey: "campaign.groups",
    icon: "fa-users",
    types: ["group", "supergroup"],
  },
  {
    key: "channel",
    labelKey: "campaign.channels",
    icon: "fa-bullhorn",
    types: ["channel"],
  },
];

/**
 * The personal account's dialogs have no separate "bot" type — a bot is just
 * a `user` dialog with `isBot: true` — so this filter checks `isBot` first
 * and falls back to `type` for everything else.
 */
const USER_CHAT_FILTERS = [
  { key: "all", labelKey: "common.all", icon: "fa-list" },
  { key: "private", labelKey: "telegram.private", icon: "fa-user" },
  { key: "group", labelKey: "campaign.groups", icon: "fa-users" },
  { key: "channel", labelKey: "campaign.channels", icon: "fa-bullhorn" },
  { key: "bot", labelKey: "telegram.bots", icon: "fa-robot" },
];

function matchesUserChatFilter(chat, filterKey) {
  if (filterKey === "all") return true;
  if (filterKey === "bot") return chat.isBot;
  if (filterKey === "private") return chat.type === "user" && !chat.isBot;
  return chat.type === filterKey;
}

// The two product names and the arrow between them read the same in either
// language; only "Two-way" is a word.
const DIRECTIONS = [
  { key: "wa_to_tg", label: "WhatsApp → Telegram" },
  { key: "tg_to_wa", label: "Telegram → WhatsApp" },
  { key: "both", labelKey: "telegram.twoWay" },
];

const CHAT_TYPE_ICONS = {
  private: "fa-user",
  group: "fa-users",
  supergroup: "fa-users-rectangle",
  channel: "fa-bullhorn",
};

/**
 * Icons for the shared chat vocabulary the server classifies both sides into
 * (`lib/chatKind.js`). A link's shape is what most rules are chosen by —
 * "mirror our group into their group" — so it is the primary filter.
 */
const KIND_ICONS = {
  person: "fa-user",
  group: "fa-users",
  channel: "fa-bullhorn",
  status: "fa-circle-notch",
  unknown: "fa-question",
};

const LINK_SHAPE_FILTERS = [
  { key: "all", labelKey: "common.all", icon: "fa-list" },
  { key: "matched", labelKey: "telegram.shapeMatched", icon: "fa-equals" },
  { key: "person", labelKey: "telegram.shapePerson", icon: "fa-user" },
  { key: "group", labelKey: "telegram.shapeGroup", icon: "fa-users" },
  { key: "channel", labelKey: "telegram.shapeChannel", icon: "fa-bullhorn" },
  { key: "mixed", labelKey: "telegram.shapeMixed", icon: "fa-shuffle" },
];

const LINK_STATE_FILTERS = [
  { key: "all", labelKey: "common.all" },
  { key: "enabled", labelKey: "common.enabled" },
  { key: "disabled", labelKey: "common.disabled" },
];

/**
 * @param {object} link a ChannelLink DTO
 * @param {string} key one of `LINK_SHAPE_FILTERS`
 */
function matchesLinkShape(link, key) {
  if (key === "all") return true;
  if (key === "matched") return link.matchedShape;
  // A "mixed" rule is one whose two sides are different kinds — a WhatsApp
  // group feeding a Telegram channel, say. Those are the rules worth finding
  // when something mirrors somewhere unexpected.
  if (key === "mixed") return !link.matchedShape;
  return link.waKind === key || link.telegramKind === key;
}

/**
 * Free-text search across everything on the row that identifies it: both
 * labels, both ids, and the operator's own note.
 */
function matchesLinkSearch(link, needle) {
  if (!needle) return true;
  const haystack = [
    link.waLabel,
    link.waJid,
    link.telegramLabel,
    link.telegramChatId,
    link.note,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(needle);
}

const STATUS_CLASSES = {
  pending: "badge-warning",
  scheduled: "badge-info",
  processing: "badge-primary",
  completed: "badge-success",
  failed: "badge-error",
  cancelled: "badge-ghost",
};

/**
 * Reshape a Telegram message DTO into the row shape `JobDetails` renders, so
 * the Messages tab opens the exact dialog the Queue page shows for the same
 * send — one vocabulary for "message details" everywhere.
 */
function messageAsJob(message) {
  return {
    platform: "telegram",
    recipient_name: message.chatLabel,
    recipient_phone: null,
    jid: message.chatId,
    job_id: message.jobId,
    type: message.type,
    text: message.text,
    caption: message.caption,
    status: message.status,
    last_error: message.lastError,
    source: message.source,
    attempts: message.attempts,
    max_attempts: message.maxAttempts,
    schedule_at: message.scheduleAt,
    processed_at: message.processedAt,
    created_at: message.createdAt,
  };
}

export default function Telegram() {
  const { t } = useTranslation();
  const chatModal = useRef(null);
  const linkModal = useRef(null);
  const chatDetailsModal = useRef(null);
  const messageDetailsModal = useRef(null);
  const { notify } = useToast();
  const [chatDetails, setChatDetails] = useState(null);
  const [messageDetails, setMessageDetails] = useState(null);

  const [account, setAccount] = useState(null);
  const [chats, setChats] = useState([]);
  const [links, setLinks] = useState([]);
  const [linkShapeFilter, setLinkShapeFilter] = useState("all");
  const [linkStateFilter, setLinkStateFilter] = useState("all");
  const [linkSearch, setLinkSearch] = useState("");
  const [messages, setMessages] = useState([]);
  const [stats, setStats] = useState({});
  const [waTargets, setWaTargets] = useState([]);
  const [tab, setTab] = useState("compose");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [chatFilter, setChatFilter] = useState("all");
  const [userChatFilter, setUserChatFilter] = useState("all");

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
  const [userSendChat, setUserSendChat] = useState("");
  const [userSendText, setUserSendText] = useState("");

  // The picker takes {value, label, group, meta}. `meta` carries the id so the
  // dropdown can disambiguate two chats with the same display name, which a
  // directory of groups routinely has.
  const waTargetOptions = useMemo(
    () =>
      waTargets.map((target) => ({
        value: target.jid,
        label: target.label,
        group: t(target.kindKey),
        meta: target.jid,
      })),
    [waTargets, t],
  );

  const telegramChatOptions = useMemo(
    () =>
      chats.map((chat) => ({
        value: chat.chatId,
        label: chat.label,
        group: t(`chatType.${chat.type}`, { defaultValue: chat.type }),
        meta: String(chat.chatId),
      })),
    [chats, t],
  );

  const visibleLinks = useMemo(() => {
    const needle = linkSearch.trim().toLowerCase();
    return links.filter(
      (link) =>
        matchesLinkShape(link, linkShapeFilter) &&
        (linkStateFilter === "all" ||
          link.enabled === (linkStateFilter === "enabled")) &&
        matchesLinkSearch(link, needle),
    );
  }, [links, linkShapeFilter, linkStateFilter, linkSearch]);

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
          kindKey: "calendar.contact",
        })),
        ...(data.groups || []).map((g) => ({
          jid: g.jid,
          label: g.name || g.subject || g.jid,
          kindKey: "calendar.group",
        })),
        ...(data.channels || []).map((c) => ({
          jid: c.jid,
          label: c.name || c.jid,
          kindKey: "telegram.channel",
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
        t("telegram.syncResult", {
          discovered: formatCount(data.discovered),
          updated: formatCount(data.updated),
        }),
        "success",
      );
      load();
    };
    const onCompleted = () => loadMessages();
    const onFailed = (data) => {
      if (!data?.willRetry)
        notify(t("telegram.sendFailed", { error: data.error }), "error");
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
  }, [load, loadMessages, notify, t]);

  async function mutate(path, options, successMessage) {
    setBusy(true);
    try {
      const response = await api(path, options);
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      notify(successMessage || result.message, "success");
      await load();
      return result.data;
    } catch (mutateError) {
      notify(mutateError.message, "error");
      return null;
    } finally {
      setBusy(false);
    }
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
      t("telegram.chatAdded"),
    );
    if (data) {
      setChatIdentifier("");
      chatModal.current?.close();
    }
  }

  async function saveLink(event) {
    event.preventDefault();
    // SearchableSelect is not a native control, so `required` on the form does
    // not cover it — without this the submit reaches the server just to be
    // refused there.
    if (!linkForm.waJid || !linkForm.telegramChatId) {
      notify(t("telegram.linkNeedsBothSides"), "error");
      return;
    }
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
      t("telegram.linkSaved"),
    );
    if (data) linkModal.current?.close();
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (!composeChat) {
      notify(t("telegram.chooseChatFirst"), "error");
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
      notify(
        isScheduled && composeSchedule
          ? t("telegram.messageScheduled")
          : t("telegram.messageSent"),
        "success",
      );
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
      if (successMessage) notify(successMessage || result.message, "success");
      return result.data;
    } catch (mutateError) {
      notify(mutateError.message, "error");
      return null;
    } finally {
      setUserBusy(false);
    }
  }

  async function syncUserChats() {
    const data = await userMutate(
      "/telegram/user-session/sync",
      { method: "POST" },
      null,
    );
    if (data) {
      notify(t("telegram.syncedChats", { count: data.count }), "success");
      await loadUserChats();
    }
  }

  async function sendAsUser(event) {
    event.preventDefault();
    if (!userSendChat) {
      notify(t("telegram.chooseChatFirst"), "error");
      return;
    }
    const formData = new FormData();
    formData.append("chatId", userSendChat);
    formData.append("text", userSendText);
    const data = await userMutate(
      "/telegram/user-session/send",
      { method: "POST", body: formData },
      t("telegram.sent"),
    );
    if (data) setUserSendText("");
  }

  const filteredChats = chats.filter((chat) => {
    if (chatFilter === "all") return true;
    const entry = CHAT_FILTERS.find((f) => f.key === chatFilter);
    return entry?.types?.includes(chat.type);
  });
  const filteredUserChats = userChats.filter((chat) =>
    matchesUserChatFilter(chat, userChatFilter),
  );

  const connected = account?.isActive;

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-brands fa-telegram text-info" />
              Telegram
            </h1>
            <p className="mt-1 text-base-content/60">
              {t("telegram.subtitle")}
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
                  mutate(
                    "/telegram/sync",
                    { method: "POST" },
                    t("telegram.syncQueued"),
                  )
                }
                disabled={busy}
              >
                <i className="fa-solid fa-rotate" />
                {t("telegram.syncChats")}
              </button>
            </div>
          ) : (
            <Link to="/session" className="btn btn-info gap-2">
              <i className="fa-brands fa-telegram" />
              {t("telegram.connect")}
            </Link>
          )}
        </div>

        {error && (
          <div className="alert alert-error mb-4">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
          </div>
        )}

        {!connected && (
          <div className="mb-6">
            <ConnectionGate
              connected={connected}
              everConnected={chats.length > 0}
              title={t("telegram.gateTitle")}
              message={t("telegram.gateMessage")}
              offlineMessage={t("telegram.gateOffline")}
              ctaHref="/session"
              ctaLabel={t("telegram.connect")}
            />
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
              {t(entry.labelKey)}
            </button>
          ))}
        </div>

        {tab === "compose" && (
          <div className="card border border-base-200 bg-base-100 shadow">
            <div className="card-body">
              <form onSubmit={sendMessage} className="space-y-4">
                <div className="form-control">
                  <label htmlFor="tg-chat" className="label py-0">
                    <span className="text-sm">{t("telegram.chat")}</span>
                  </label>
                  <select
                    id="tg-chat"
                    className="select w-full"
                    value={composeChat}
                    onChange={(event) => setComposeChat(event.target.value)}
                  >
                    <option value="">{t("telegram.chooseChat")}</option>
                    {chats
                      .filter((chat) => chat.canPost && chat.isActive)
                      .map((chat) => (
                        <option key={chat.chatId} value={chat.chatId}>
                          {chat.label} (
                          {t(`telegramChatType.${chat.type}`, {
                            defaultValue: chat.type,
                          })}
                          )
                        </option>
                      ))}
                  </select>
                </div>

                <MarkdownEditor
                  value={composeText}
                  onChange={setComposeText}
                  label={t("common.message")}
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
                    <span className="text-sm">
                      {t("telegram.scheduleLater")}
                    </span>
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
                    <span>{t("telegram.linkedNotice")}</span>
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
                  {isScheduled ? t("telegram.schedule") : t("templates.send")}
                </button>
              </form>
            </div>
          </div>
        )}

        {tab === "chats" && (
          <>
            <div className="card border border-base-200 bg-base-100 shadow">
              <div className="card-body">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="card-title text-lg">
                      {t("campaign.chats")}
                    </h2>
                    <p className="text-xs text-base-content/60">
                      {t("telegram.chatsHint")}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm gap-2"
                    disabled={!connected}
                    onClick={() => chatModal.current?.showModal()}
                  >
                    <i className="fa-solid fa-plus" />
                    {t("telegram.addChat")}
                  </button>
                </div>

                <div className="mb-3 flex flex-wrap gap-2">
                  {CHAT_FILTERS.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      className={`btn btn-xs gap-1.5 ${chatFilter === entry.key ? "btn-primary" : "btn-ghost"}`}
                      onClick={() => setChatFilter(entry.key)}
                    >
                      <i className={`fa-solid ${entry.icon}`} />
                      {t(entry.labelKey)}
                    </button>
                  ))}
                </div>

                <DataTable
                  columns={[
                    t("telegram.chat"),
                    t("common.type"),
                    t("telegram.members"),
                    t("telegram.added"),
                    t("common.actions"),
                  ]}
                  empty={filteredChats.length === 0}
                  emptyIcon="fa-comments"
                  emptyText={
                    chats.length === 0
                      ? t("telegram.noChats")
                      : t("telegram.noChatsForFilter")
                  }
                  containerClassName="overflow-x-auto w-full"
                  tableClassName="table table-zebra w-full"
                >
                  {filteredChats.map((chat) => (
                    <tr
                      key={chat.chatId}
                      className={`hover ${CLICKABLE_ROW_CLASS}`}
                      {...rowClickProps(() => {
                        setChatDetails(chat);
                        chatDetailsModal.current?.showModal();
                      })}
                    >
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
                          {t(`telegramChatType.${chat.type}`, {
                            defaultValue: chat.type,
                          })}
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
                          label={t("telegram.chatActions", {
                            label: chat.label,
                          })}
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
                              {t("telegram.linkToWhatsApp")}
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
                                  t("telegram.chatRemoved"),
                                )
                              }
                            >
                              <i className="fa-solid fa-trash" />
                              {t("common.remove")}
                            </button>
                          </li>
                        </ActionMenu>
                      </td>
                    </tr>
                  ))}
                </DataTable>
              </div>
            </div>

            {userStatus.connected ? (
              <div className="card mt-6 border border-base-200 bg-base-100 shadow">
                <div className="card-body">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="card-title text-lg">
                        {t("telegram.personalChats")}
                      </h2>
                      <p className="text-xs text-base-content/60">
                        {t("telegram.personalChatsHint", {
                          account: userStatus.username
                            ? `@${userStatus.username}`
                            : userStatus.phoneNumber,
                        })}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm gap-2"
                      onClick={syncUserChats}
                      disabled={userBusy}
                    >
                      <i className="fa-solid fa-rotate" />
                      {t("telegram.syncChats")}
                    </button>
                  </div>

                  <div className="mb-3 flex flex-wrap gap-2">
                    {USER_CHAT_FILTERS.map((entry) => (
                      <button
                        key={entry.key}
                        type="button"
                        className={`btn btn-xs gap-1.5 ${userChatFilter === entry.key ? "btn-primary" : "btn-ghost"}`}
                        onClick={() => setUserChatFilter(entry.key)}
                      >
                        <i className={`fa-solid ${entry.icon}`} />
                        {t(entry.labelKey)}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <DataTable
                      columns={[
                        t("telegram.chat"),
                        t("common.type"),
                        t("telegram.unread"),
                      ]}
                      empty={filteredUserChats.length === 0}
                      emptyIcon="fa-comments"
                      emptyText={
                        userChats.length === 0
                          ? t("telegram.noSyncedChats")
                          : t("telegram.noChatsForFilter")
                      }
                      containerClassName="overflow-x-auto w-full max-h-96 overflow-y-auto"
                      tableClassName="table table-zebra w-full"
                    >
                      {filteredUserChats.map((chat) => (
                        <tr
                          key={chat.chatId}
                          className={`hover cursor-pointer ${userSendChat === chat.chatId ? "bg-base-200" : ""}`}
                          onClick={() => setUserSendChat(chat.chatId)}
                        >
                          <td>
                            <div className="flex items-center gap-2">
                              <i
                                className={`fa-solid ${chat.isBot ? "fa-robot" : USER_CHAT_TYPE_ICONS[chat.type] || "fa-comment"} text-info`}
                              />
                              {chat.label}
                            </div>
                          </td>
                          <td>
                            <span className="badge badge-ghost badge-sm">
                              {chat.isBot
                                ? t("telegram.bot")
                                : t(`telegramChatType.${chat.type}`, {
                                    defaultValue: chat.type,
                                  })}
                            </span>
                          </td>
                          <td>
                            {chat.unreadCount > 0 ? (
                              <span className="badge badge-primary badge-sm">
                                {formatCount(chat.unreadCount)}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </DataTable>

                    <form onSubmit={sendAsUser} className="space-y-3">
                      <p className="text-xs text-base-content/60">
                        {t("telegram.sendAsYourselfHint")}
                      </p>
                      <MarkdownEditor
                        value={userSendText}
                        onChange={setUserSendText}
                        label={t("telegram.sendAsYourself")}
                        platform="telegram"
                        rows={5}
                      />
                      <button
                        type="submit"
                        className="btn btn-info btn-sm gap-2"
                        disabled={userBusy || !userSendChat || !userSendText}
                      >
                        {userBusy && (
                          <span className="loading loading-spinner loading-xs" />
                        )}
                        <i className="fa-solid fa-paper-plane" />
                        {t("templates.send")}
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-xs text-base-content/50">
                <i className="fa-solid fa-circle-info" />{" "}
                {t("telegram.personalNotConnected")}{" "}
                <Link to="/session" className="link link-primary">
                  {t("telegram.personalConnectLink")}
                </Link>{" "}
                {t("telegram.personalConnectAfter")}
              </p>
            )}
          </>
        )}

        {tab === "links" && (
          <div className="card border border-base-200 bg-base-100 shadow">
            <div className="card-body">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="card-title text-lg">
                    {t("telegram.mirroringRules")}
                  </h2>
                  <p className="text-xs text-base-content/60">
                    {t("telegram.mirroringHint")}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm gap-2"
                  onClick={() => linkModal.current?.showModal()}
                >
                  <i className="fa-solid fa-plus" />
                  {t("telegram.addLink")}
                </button>
              </div>

              <div className="mb-3 flex flex-wrap items-center gap-2">
                {LINK_SHAPE_FILTERS.map((entry) => (
                  <button
                    type="button"
                    key={entry.key}
                    className={`btn btn-xs gap-1.5 ${
                      linkShapeFilter === entry.key
                        ? "btn-primary"
                        : "btn-ghost"
                    }`}
                    onClick={() => setLinkShapeFilter(entry.key)}
                  >
                    <i className={`fa-solid ${entry.icon}`} />
                    {t(entry.labelKey)}
                  </button>
                ))}
              </div>

              <div className="mb-4 flex flex-wrap items-center gap-2">
                <label className="input input-sm flex flex-1 items-center gap-2 sm:max-w-xs">
                  <i className="fa-solid fa-magnifying-glass opacity-50" />
                  <input
                    type="search"
                    className="grow"
                    placeholder={t("telegram.searchLinks")}
                    value={linkSearch}
                    onChange={(event) => setLinkSearch(event.target.value)}
                  />
                </label>
                <div className="join">
                  {LINK_STATE_FILTERS.map((entry) => (
                    <button
                      type="button"
                      key={entry.key}
                      className={`btn join-item btn-xs ${
                        linkStateFilter === entry.key ? "btn-active" : ""
                      }`}
                      onClick={() => setLinkStateFilter(entry.key)}
                    >
                      {t(entry.labelKey)}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-base-content/60">
                  {t("telegram.linkCount", {
                    shown: formatCount(visibleLinks.length),
                    total: formatCount(links.length),
                  })}
                </span>
              </div>

              <DataTable
                columns={[
                  "WhatsApp",
                  t("telegram.direction"),
                  "Telegram",
                  t("telegram.mirrored"),
                  {
                    label: t("queue.created"),
                    className: "hidden lg:table-cell",
                  },
                  t("common.actions"),
                ]}
                empty={visibleLinks.length === 0}
                emptyIcon="fa-link"
                emptyText={
                  links.length === 0
                    ? t("telegram.noLinks")
                    : t("telegram.noMatchingLinks")
                }
                containerClassName="overflow-x-auto w-full"
                tableClassName="table table-zebra w-full"
              >
                {visibleLinks.map((link) => (
                  <Fragment key={link.id}>
                    <tr className={`hover ${link.enabled ? "" : "opacity-60"}`}>
                      <td>
                        <p className="flex items-center gap-1.5 font-medium">
                          <i
                            className={`fa-solid ${KIND_ICONS[link.waKind]} text-xs opacity-60`}
                            title={t(`chatKind.${link.waKind}`, {
                              defaultValue: link.waKind,
                            })}
                          />
                          {link.waLabel}
                        </p>
                        {/* A JID is an identifier: bidi reordering makes one
                          unreadable, so it stays LTR in both locales. */}
                        <p dir="ltr" className="font-mono text-xs opacity-60">
                          {link.waJid}
                        </p>
                      </td>
                      <td>
                        <span className="badge badge-outline badge-sm">
                          {t(`telegramDirection.${link.direction}`, {
                            defaultValue: link.directionLabel,
                          })}
                        </span>
                        {!link.matchedShape && (
                          <span
                            className="badge badge-ghost badge-sm mt-1 block gap-1"
                            title={t("telegram.shapeMixedHint")}
                          >
                            <i className="fa-solid fa-shuffle text-xs" />
                            {t("telegram.shapeMixed")}
                          </span>
                        )}
                      </td>
                      <td>
                        <p className="flex items-center gap-1.5 font-medium">
                          <i
                            className={`fa-solid ${KIND_ICONS[link.telegramKind]} text-xs opacity-60`}
                            title={t(`chatKind.${link.telegramKind}`, {
                              defaultValue: link.telegramKind,
                            })}
                          />
                          {link.telegramLabel}
                        </p>
                        <p dir="ltr" className="font-mono text-xs opacity-60">
                          {link.telegramChatId}
                        </p>
                      </td>
                      <td className="text-sm">
                        {link.mirroredCount > 0 ? (
                          <>
                            {t("telegram.mirroredTimes", {
                              count: link.mirroredCount,
                            })}
                            <span className="block text-xs opacity-60">
                              {formatDateTime(link.lastMirroredAt)}
                            </span>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="hidden lg:table-cell text-xs opacity-60">
                        {formatDateTime(link.createdAt)}
                        {link.createdBy && (
                          <span className="block">{link.createdBy}</span>
                        )}
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            className="toggle toggle-sm"
                            checked={link.enabled}
                            aria-label={
                              link.enabled
                                ? t("telegram.disableLink")
                                : t("telegram.enableLink")
                            }
                            onChange={() =>
                              mutate(
                                `/telegram/links/${link.id}`,
                                {
                                  method: "PATCH",
                                  headers: {
                                    "Content-Type": "application/json",
                                  },
                                  body: JSON.stringify({
                                    enabled: !link.enabled,
                                  }),
                                },
                                t("telegram.linkUpdated"),
                              )
                            }
                          />
                          <ActionMenu
                            label={t("telegram.linkActions")}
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
                                    t("telegram.linkRemoved"),
                                  )
                                }
                              >
                                <i className="fa-solid fa-trash" />
                                {t("common.remove")}
                              </button>
                            </li>
                          </ActionMenu>
                        </div>
                      </td>
                    </tr>
                    {link.note && (
                      <tr>
                        <td colSpan="6" className="py-2 text-xs opacity-70">
                          <i className="fa-solid fa-note-sticky me-2" />
                          {link.note}
                        </td>
                      </tr>
                    )}
                  </Fragment>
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
                    {t(`jobStatus.${key}`, { defaultValue: key })}:{" "}
                    {formatCount(stats[key] ?? 0)}
                  </span>
                ))}
              </div>
              <DataTable
                columns={[
                  t("telegram.chat"),
                  t("common.message"),
                  t("common.status"),
                  t("nav.scheduled"),
                  t("common.actions"),
                ]}
                empty={messages.length === 0}
                emptyIcon="fa-paper-plane"
                emptyText={t("telegram.noMessages")}
                containerClassName="overflow-x-auto w-full"
                tableClassName="table table-zebra w-full"
              >
                {messages.map((message) => (
                  <tr
                    key={message.jobId}
                    className={`hover ${CLICKABLE_ROW_CLASS}`}
                    {...rowClickProps(() => {
                      setMessageDetails(messageAsJob(message));
                      messageDetailsModal.current?.showModal();
                    })}
                  >
                    <td>
                      <p className="font-medium">{message.chatLabel}</p>
                      {message.isMirrored && (
                        <span className="badge badge-info badge-xs gap-1">
                          <i className="fa-solid fa-link" />
                          {t("telegram.mirroredBadge")}
                        </span>
                      )}
                    </td>
                    <td className="max-w-[280px] truncate text-sm">
                      {message.text ||
                        message.caption ||
                        `(${t(`messageType.${message.type}`, {
                          defaultValue: message.type,
                        })})`}
                    </td>
                    <td>
                      <span
                        className={`badge badge-sm ${STATUS_CLASSES[message.status] || ""}`}
                      >
                        {t(`jobStatus.${message.status}`, {
                          defaultValue: message.status,
                        })}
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
                              t("telegram.messageCancelled"),
                            );
                            await loadMessages();
                          }}
                        >
                          {t("common.cancel")}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </DataTable>
            </div>
          </div>
        )}

        <dialog ref={chatModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box">
            <form onSubmit={addChat}>
              <h3 className="mb-2 text-lg font-bold">
                {t("telegram.addChatTitle")}
              </h3>
              <p className="mb-4 text-sm text-base-content/60">
                {t("telegram.addChatHint")}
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
                  {t("common.cancel")}
                </button>
                <button type="submit" className="btn btn-info" disabled={busy}>
                  {t("common.add")}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop
            modalRef={chatModal}
            label={t("telegram.closeAddChat")}
          />
        </dialog>

        <dialog ref={linkModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box">
            <form onSubmit={saveLink}>
              <h3 className="mb-4 text-lg font-bold">
                {t("telegram.linkChat")}
              </h3>

              <div className="form-control mb-3">
                <label htmlFor="link-wa" className="label py-0">
                  <span className="text-sm">
                    {t("telegram.whatsAppTarget")}
                  </span>
                </label>
                {/* A directory of contacts, groups and channels runs into the
                    hundreds — a native select is unusable at that size, which
                    is what SearchableSelect exists for. Grouped by kind so the
                    shape of the link being built is visible while choosing. */}
                <SearchableSelect
                  id="link-wa"
                  options={waTargetOptions}
                  groupBy
                  value={linkForm.waJid}
                  placeholder={t("select.placeholder")}
                  emptyText={t("telegram.noWaTargets")}
                  onChange={(value, option) =>
                    setLinkForm({
                      ...linkForm,
                      waJid: value,
                      waLabel: option?.label || "",
                    })
                  }
                />
              </div>

              <div className="form-control mb-3">
                <label htmlFor="link-tg" className="label py-0">
                  <span className="text-sm">{t("telegram.telegramChat")}</span>
                </label>
                <SearchableSelect
                  id="link-tg"
                  options={telegramChatOptions}
                  groupBy
                  value={linkForm.telegramChatId}
                  placeholder={t("select.placeholder")}
                  emptyText={t("telegram.noChats")}
                  onChange={(value) =>
                    setLinkForm({ ...linkForm, telegramChatId: value })
                  }
                />
              </div>

              <div className="form-control mb-3">
                <label htmlFor="link-direction" className="label py-0">
                  <span className="text-sm">{t("telegram.direction")}</span>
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
                      {entry.label ?? t(entry.labelKey)}
                    </option>
                  ))}
                </select>
              </div>

              <input
                className="input w-full"
                placeholder={t("telegram.notePlaceholder")}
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
                  {t("common.cancel")}
                </button>
                <button type="submit" className="btn btn-info" disabled={busy}>
                  {t("telegram.saveLink")}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop
            modalRef={linkModal}
            label={t("telegram.closeLinkForm")}
          />
        </dialog>

        <DetailsDialog
          modalRef={chatDetailsModal}
          title={t("telegram.chatDetailsTitle")}
          icon="fa-comments"
        >
          {chatDetails && (
            <>
              <p className="flex items-center gap-2 text-sm font-medium">
                <i
                  className={`fa-solid ${CHAT_TYPE_ICONS[chatDetails.type] || "fa-comment"} text-info`}
                />
                <span className="min-w-0 truncate">{chatDetails.label}</span>
                <span className="badge badge-ghost badge-sm ms-auto">
                  {t(`telegramChatType.${chatDetails.type}`, {
                    defaultValue: chatDetails.type,
                  })}
                </span>
              </p>

              <div>
                {chatDetails.username && (
                  <DetailRow
                    label={t("details.username")}
                    value={`@${chatDetails.username}`}
                  />
                )}
                <DetailRow
                  label={t("details.technicalId")}
                  value={chatDetails.chatId}
                />
              </div>

              <DetailText
                label={t("details.description")}
                value={chatDetails.description}
              />

              <DetailFacts
                items={[
                  {
                    label: t("telegram.members"),
                    value: chatDetails.memberCount
                      ? formatCount(chatDetails.memberCount)
                      : null,
                  },
                  {
                    label: t("telegram.added"),
                    value: chatDetails.createdAt
                      ? formatDateTime(chatDetails.createdAt)
                      : null,
                  },
                ]}
              />
            </>
          )}
        </DetailsDialog>

        <JobDetails modalRef={messageDetailsModal} job={messageDetails} />
      </div>
    </DashboardLayout>
  );
}
