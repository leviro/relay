import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import { api, apiJson } from "../lib/api.js";
import { formatDateTime } from "../lib/date.js";
import socket from "../lib/socket.js";

const SOURCE_ICONS = {
  label: "fa-tag",
  local_group: "fa-folder-open",
  manual: "fa-pen",
  template: "fa-file-lines",
};
const STATUS_BADGE = {
  draft: "badge-ghost",
  queued: "badge-warning",
  running: "badge-warning badge-outline",
  done: "badge-success",
  failed: "badge-error",
};
const EMPTY_FORM = {
  name: "",
  text: "",
  platform: "whatsapp",
  telegramIdentity: "",
  delayMinSeconds: 3,
  delayMaxSeconds: 8,
  scheduledStartTime: "",
  recipients: [],
  // Set only when the message came from a template. `templateVersion` is the
  // exact snapshot the campaign is pinned to — the server sends that version's
  // content, not whatever the template says by the time the queue runs.
  templateId: "",
  templateVersion: "",
};

const CHANGE_TYPE_META = {
  create: { label: "Created", icon: "fa-plus", tone: "badge-success" },
  update: { label: "Edited", icon: "fa-pen", tone: "badge-info" },
  restore: {
    label: "Restored",
    icon: "fa-clock-rotate-left",
    tone: "badge-warning",
  },
};

function recipientPhone(item) {
  return (
    item.phoneNumber ||
    item.phone_number ||
    (item.jid?.includes("@") ? item.jid.split("@")[0] : item.jid) ||
    ""
  );
}

function recipientLabel(item) {
  return (
    item.name ||
    item.notify ||
    item.subject ||
    recipientPhone(item) ||
    "Unknown recipient"
  );
}

export default function Campaign() {
  const modal = useRef(null);
  const workingHoursModal = useRef(null);
  const { confirm } = useAppDialog();
  const [data, setData] = useState({
    campaigns: [],
    total: 0,
    waGroups: [],
    waContacts: [],
    waChannels: [],
    telegramBotConnected: false,
    telegramPersonalConnected: false,
    telegramChats: [],
    telegramUserChats: [],
    templates: [],
  });
  const [templateVersions, setTemplateVersions] = useState([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [progress, setProgress] = useState({});
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("groups");
  const [search, setSearch] = useState("");
  const [custom, setCustom] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [warning, setWarning] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await apiJson("/campaign");
      setData({
        campaigns: result.campaigns || [],
        total: result.total || 0,
        waGroups: result.waGroups || [],
        waContacts: result.waContacts || [],
        waChannels: result.waChannels || [],
        telegramBotConnected: Boolean(result.telegramBotConnected),
        telegramPersonalConnected: Boolean(result.telegramPersonalConnected),
        telegramChats: result.telegramChats || [],
        telegramUserChats: result.telegramUserChats || [],
        templates: result.templates || [],
      });
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();

    const onProgress = (event) => {
      setProgress((current) => ({ ...current, [event.campaignId]: event }));
      setData((current) => ({
        ...current,
        campaigns: current.campaigns.map((campaign) =>
          campaign._id === event.campaignId
            ? {
                ...campaign,
                status: event.isDone ? "done" : "running",
                sentCount: event.sentCount,
                failedCount: event.failedCount,
              }
            : campaign,
        ),
      }));
    };
    const onSession = (event) => {
      if (event?.status !== "logged_out") return;
      setData((current) => ({
        ...current,
        waGroups: [],
        waContacts: [],
      }));
      setForm((current) => ({ ...current, recipients: [] }));
    };
    const onSync = (event) => {
      if (event?.directoryUpdatedAt) void load();
    };

    socket.connect();
    socket.on("wa:campaign:progress", onProgress);
    // Telegram campaigns (bot or personal) publish the same event shape on
    // their own channel — one handler covers both.
    socket.on("tg:campaign:progress", onProgress);
    socket.on("wa:session", onSession);
    socket.on("wa:sync:progress", onSync);
    return () => {
      socket.off("wa:campaign:progress", onProgress);
      socket.off("tg:campaign:progress", onProgress);
      socket.off("wa:session", onSession);
      socket.off("wa:sync:progress", onSync);
    };
  }, [load]);

  const isSelected = (jid) =>
    form.recipients.some((recipient) => recipient.jid === jid);

  function toggleRecipient(jid, name) {
    setForm((current) => ({
      ...current,
      recipients: current.recipients.some((recipient) => recipient.jid === jid)
        ? current.recipients.filter((recipient) => recipient.jid !== jid)
        : [...current.recipients, { jid, name }],
    }));
  }

  /**
   * Pick a template: load its history, pin the newest version, and copy that
   * version's text into the message box. The server re-resolves the pinned
   * version at create time, so what is shown here and what gets sent come from
   * the same snapshot.
   */
  async function selectTemplate(templateId) {
    if (!templateId) {
      setTemplateVersions([]);
      setForm((current) => ({
        ...current,
        templateId: "",
        templateVersion: "",
      }));
      return;
    }
    setLoadingVersions(true);
    try {
      const result = await apiJson(`/templates/${templateId}/versions`);
      const versions = result.versions || [];
      setTemplateVersions(versions);
      const newest = versions[0];
      setForm((current) => ({
        ...current,
        templateId,
        templateVersion: newest ? String(newest.version) : "",
        text: newest?.text ?? current.text,
        name:
          current.name.trim() ||
          `${data.templates.find((t) => t.id === templateId)?.name ?? "Template"} campaign`,
      }));
    } catch (err) {
      setError(err.message);
      setTemplateVersions([]);
    } finally {
      setLoadingVersions(false);
    }
  }

  function selectTemplateVersion(version) {
    const snapshot = templateVersions.find(
      (entry) => String(entry.version) === String(version),
    );
    setForm((current) => ({
      ...current,
      templateVersion: String(version),
      text: snapshot?.text ?? current.text,
    }));
  }

  /** Stop tracking the template so the message can be edited freely. */
  function detachTemplate() {
    setTemplateVersions([]);
    setForm((current) => ({ ...current, templateId: "", templateVersion: "" }));
  }

  async function queueCampaign(id, bypass = false, adjust = false) {
    const response = await api(`/campaign/${id}/queue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bypassWorkingHours: bypass,
        adjustToWorkingHours: adjust,
      }),
    });
    const result = await response.json();

    if (!result.success && result.code === "OUTSIDE_WORKING_HOURS") {
      setWarning({ id, ...result.details, error: result.error });
      modal.current?.close();
      await load();
      if (!workingHoursModal.current?.open) {
        workingHoursModal.current?.showModal();
      }
      return false;
    }
    if (!result.success) throw new Error(result.error);

    setWarning(null);
    workingHoursModal.current?.close();
    await load();
    return true;
  }

  async function submit(bypass = false) {
    if (
      !form.name.trim() ||
      !form.text.trim() ||
      form.recipients.length === 0 ||
      (form.platform === "telegram" && !form.telegramIdentity)
    ) {
      setError(
        !form.name.trim()
          ? "Campaign name is required"
          : !form.text.trim()
            ? "Campaign message is required"
            : form.recipients.length === 0
              ? "Add at least one recipient"
              : "Choose whether this campaign sends from the bot or the personal account",
      );
      return;
    }

    setSubmitting(true);
    try {
      const response = await api("/campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          messageType: "text",
          recipientJids: JSON.stringify(form.recipients),
        }),
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);

      if (await queueCampaign(result.data.campaignId, bypass)) {
        modal.current?.close();
        await load();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function resolveWorkingHours(bypass) {
    if (!warning?.id) return;
    setSubmitting(true);
    try {
      await queueCampaign(warning.id, bypass, !bypass);
    } catch (err) {
      setError(err.message);
      workingHoursModal.current?.close();
    } finally {
      setSubmitting(false);
    }
  }

  async function deleteCampaign(id) {
    const accepted = await confirm({
      title: "Delete campaign?",
      message:
        "This campaign and its delivery history will be permanently deleted.",
      confirmLabel: "Delete campaign",
      tone: "danger",
    });
    if (!accepted) return;
    try {
      const response = await api(`/campaign/${id}`, { method: "DELETE" });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  function openModal() {
    setForm(EMPTY_FORM);
    setTemplateVersions([]);
    setWarning(null);
    setError(null);
    setSearch("");
    setCustom("");
    setTab("groups");
    modal.current?.showModal();
  }

  function setPlatform(platform) {
    setForm((current) => ({
      ...current,
      platform,
      telegramIdentity: "",
      recipients: [],
    }));
    setTab(platform === "telegram" ? "chats" : "groups");
  }

  const telegramSourceChats =
    form.telegramIdentity === "personal"
      ? data.telegramUserChats
      : data.telegramChats;
  // Both the bot directory (`type`) and the personal dialog list (`type`)
  // use "channel" for the same concept, so one filter covers either source.
  const telegramPickerSource =
    form.platform === "telegram" && form.telegramIdentity
      ? telegramSourceChats
          .filter((chat) =>
            tab === "channels"
              ? chat.type === "channel"
              : chat.type !== "channel",
          )
          .map((chat) => ({ jid: chat.chatId, name: chat.label }))
      : [];

  const waPickerSource =
    tab === "groups"
      ? data.waGroups
      : tab === "channels"
        ? data.waChannels
        : data.waContacts;

  const pickerItems = (
    form.platform === "telegram" ? telegramPickerSource : waPickerSource
  ).filter(
    (item) =>
      !search ||
      `${recipientLabel(item)} ${recipientPhone(item)}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );

  const stats = [
    { label: "Total", value: data.total, icon: "fa-list-check", color: "" },
    {
      label: "Queued",
      value: data.campaigns.filter((c) =>
        ["queued", "running"].includes(c.status),
      ).length,
      icon: "fa-clock",
      color: "text-warning",
    },
    {
      label: "Done",
      value: data.campaigns.filter((c) => c.status === "done").length,
      icon: "fa-check-circle",
      color: "text-success",
    },
    {
      label: "Failed",
      value: data.campaigns.filter((c) => c.status === "failed").length,
      icon: "fa-circle-xmark",
      color: "text-error",
    },
  ];

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <header className="mb-6 flex flex-col justify-between gap-4 md:mb-8 md:flex-row md:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight sm:text-3xl">
              <i className="fa-solid fa-bullhorn text-primary" />
              Campaigns
            </h1>
            <p className="text-base-content/60 mt-1">
              Bulk WhatsApp broadcasts with smart delivery controls.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary gap-2 w-full md:w-auto"
            onClick={openModal}
          >
            <i className="fa-solid fa-plus" />
            New Campaign
          </button>
        </header>

        {error && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setError(null)}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        )}

        <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 md:mb-8 md:grid-cols-4">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="stat rounded-xl border border-base-200 bg-base-100 p-3 shadow-sm sm:p-4"
            >
              <div className={`stat-figure ${stat.color || "text-primary"}`}>
                <i className={`fa-solid ${stat.icon} text-2xl`} />
              </div>
              <div className="stat-title text-xs">{stat.label}</div>
              <div className={`stat-value text-2xl ${stat.color}`}>
                {stat.value}
              </div>
            </div>
          ))}
        </div>

        <div className="card bg-base-100 shadow-xl border border-base-200">
          <div className="card-body p-0">
            <DataTable
              columns={[
                "Campaign",
                "Recipients",
                { label: "Progress", className: "hidden md:table-cell" },
                "Status",
                { label: "Created", className: "hidden lg:table-cell" },
                "Actions",
              ]}
              empty={data.campaigns.length === 0}
              emptyIcon="fa-bullhorn"
              emptyText="No campaigns yet. Create your first one!"
              tableClassName="table table-zebra"
            >
              {data.campaigns.map((campaign) => {
                const percent =
                  progress[campaign._id]?.progress ??
                  (campaign.status === "done" ? 100 : 0);
                return (
                  <tr key={campaign._id} className="hover">
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary text-sm shrink-0">
                          <i
                            className={`fa-solid ${SOURCE_ICONS[campaign.source] || "fa-bullhorn"}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <i
                              className={`fa-brands ${campaign.platform === "telegram" ? "fa-telegram text-info" : "fa-whatsapp text-success"} text-xs`}
                              title={
                                campaign.platform === "telegram"
                                  ? `Telegram (${campaign.telegramIdentity || "bot"})`
                                  : "WhatsApp"
                              }
                            />
                            <div className="font-semibold text-sm truncate">
                              {campaign.name}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs text-base-content/50">
                            <span>{campaign.messageType}</span>
                            {campaign.templateId && (
                              <span
                                className="badge badge-outline badge-xs gap-1 font-mono"
                                title={`Pinned to version ${campaign.templateVersion} of "${
                                  data.templates.find(
                                    (t) => t.id === campaign.templateId,
                                  )?.name ?? "a deleted template"
                                }"`}
                              >
                                <i className="fa-solid fa-code-branch" />
                                {data.templates.find(
                                  (t) => t.id === campaign.templateId,
                                )?.name ?? "template"}{" "}
                                v{campaign.templateVersion}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="font-mono text-sm whitespace-nowrap">
                      <span className="text-success">
                        {campaign.sentCount || 0}
                      </span>{" "}
                      / {campaign.totalRecipients || 0}
                      {campaign.failedCount > 0 && (
                        <span className="text-error ml-1">
                          ({campaign.failedCount} failed)
                        </span>
                      )}
                    </td>
                    <td className="hidden md:table-cell min-w-[150px]">
                      <div className="flex items-center gap-2">
                        <progress
                          className={`progress w-full ${percent >= 100 ? "progress-success" : campaign.status === "failed" ? "progress-error" : "progress-warning"}`}
                          value={percent}
                          max="100"
                        />
                        <span className="text-xs">{percent}%</span>
                      </div>
                    </td>
                    <td>
                      <span
                        className={`badge badge-sm ${STATUS_BADGE[campaign.status] || "badge-ghost"}`}
                      >
                        {campaign.status}
                      </span>
                    </td>
                    <td className="hidden lg:table-cell text-xs text-base-content/50">
                      {campaign.createdAt && formatDateTime(campaign.createdAt)}
                    </td>
                    <td>
                      <div className="flex gap-1">
                        {campaign.status === "draft" && (
                          <button
                            type="button"
                            className="btn btn-xs btn-success gap-1"
                            onClick={() =>
                              queueCampaign(campaign._id).catch((err) =>
                                setError(err.message),
                              )
                            }
                          >
                            <i className="fa-solid fa-play" />
                            Queue
                          </button>
                        )}
                        {["draft", "done", "failed"].includes(
                          campaign.status,
                        ) && (
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost text-error"
                            onClick={() => deleteCampaign(campaign._id)}
                          >
                            <i className="fa-solid fa-trash" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </DataTable>
          </div>
        </div>

        <dialog ref={modal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box max-w-3xl">
            <h3 className="font-bold text-xl mb-6 flex items-center gap-2">
              <i className="fa-solid fa-plus-circle text-primary" />
              New Campaign
            </h3>

            <div className="space-y-4">
              <div className="form-control">
                <label htmlFor="campaign-name" className="label font-medium">
                  Campaign name <span className="text-error">*</span>
                </label>
                <input
                  id="campaign-name"
                  className="input w-full"
                  placeholder="e.g. August customer update"
                  value={form.name}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                  required
                />
              </div>

              <div className="form-control">
                <span className="label font-medium">Platform</span>
                <div className="tabs tabs-box bg-base-200 w-fit">
                  <button
                    type="button"
                    className={`tab tab-sm gap-2 ${form.platform === "whatsapp" ? "tab-active" : ""}`}
                    onClick={() => setPlatform("whatsapp")}
                  >
                    <i className="fa-brands fa-whatsapp" />
                    WhatsApp
                  </button>
                  <button
                    type="button"
                    className={`tab tab-sm gap-2 ${form.platform === "telegram" ? "tab-active" : ""}`}
                    onClick={() => setPlatform("telegram")}
                  >
                    <i className="fa-brands fa-telegram" />
                    Telegram
                  </button>
                </div>
              </div>

              {form.platform === "telegram" && (
                <div className="form-control">
                  <span className="label font-medium">Send from</span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!data.telegramBotConnected}
                      title={
                        !data.telegramBotConnected
                          ? "Connect the bot on the Connections page first"
                          : undefined
                      }
                      className={`btn btn-sm gap-2 ${form.telegramIdentity === "bot" ? "btn-primary" : "btn-outline"}`}
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          telegramIdentity: "bot",
                          recipients: [],
                        }))
                      }
                    >
                      Bot
                    </button>
                    <button
                      type="button"
                      disabled={!data.telegramPersonalConnected}
                      title={
                        !data.telegramPersonalConnected
                          ? "Connect a personal account on the Connections page first"
                          : undefined
                      }
                      className={`btn btn-sm gap-2 ${form.telegramIdentity === "personal" ? "btn-primary" : "btn-outline"}`}
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          telegramIdentity: "personal",
                          recipients: [],
                        }))
                      }
                    >
                      Personal account
                    </button>
                  </div>
                  {!data.telegramBotConnected &&
                    !data.telegramPersonalConnected && (
                      <p className="mt-1 text-xs text-warning">
                        <i className="fa-solid fa-triangle-exclamation" />{" "}
                        Neither is connected yet — connect one in{" "}
                        <Link to="/session" className="link">
                          Connections
                        </Link>
                        .
                      </p>
                    )}
                </div>
              )}

              <div>
                <label htmlFor="recipients" className="label">
                  <span className=" font-medium">Recipients *</span>
                  <span className="text-sm">
                    {form.recipients.length} selected
                  </span>
                </label>
                <input
                  id="recipients"
                  className="input  input-sm w-full"
                  placeholder="Search contacts, groups..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>

              <div className="tabs tabs-box bg-base-200">
                {form.platform === "telegram" ? (
                  <>
                    <button
                      type="button"
                      className={`tab tab-sm ${tab === "chats" ? "tab-active" : ""}`}
                      onClick={() => setTab("chats")}
                    >
                      Chats
                    </button>
                    <button
                      type="button"
                      className={`tab tab-sm ${tab === "channels" ? "tab-active" : ""}`}
                      onClick={() => setTab("channels")}
                    >
                      Channels
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={`tab tab-sm ${tab === "groups" ? "tab-active" : ""}`}
                      onClick={() => setTab("groups")}
                    >
                      Groups
                    </button>
                    <button
                      type="button"
                      className={`tab tab-sm ${tab === "contacts" ? "tab-active" : ""}`}
                      onClick={() => setTab("contacts")}
                    >
                      Contacts
                    </button>
                    <button
                      type="button"
                      className={`tab tab-sm ${tab === "channels" ? "tab-active" : ""}`}
                      onClick={() => setTab("channels")}
                    >
                      Channels
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className={`tab tab-sm ${tab === "custom" ? "tab-active" : ""}`}
                  onClick={() => setTab("custom")}
                >
                  Custom {form.platform === "telegram" ? "Chat ID" : "Numbers"}
                </button>
              </div>

              {tab === "custom" ? (
                <div className="flex gap-2">
                  <input
                    className="input  flex-1"
                    value={custom}
                    placeholder={
                      form.platform === "telegram"
                        ? "-1001234567890"
                        : "+201000000000"
                    }
                    onChange={(event) => setCustom(event.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      if (custom && !isSelected(custom))
                        toggleRecipient(custom, custom);
                      setCustom("");
                    }}
                  >
                    Add
                  </button>
                </div>
              ) : (
                <div className="max-h-40 overflow-y-auto border border-base-200 rounded-lg divide-y">
                  {pickerItems.length === 0 && (
                    <p className="p-3 text-sm text-base-content/50 text-center">
                      {search
                        ? "No matches"
                        : form.platform === "telegram" && !form.telegramIdentity
                          ? "Choose Bot or Personal account above first"
                          : form.platform === "telegram"
                            ? "Nothing available — sync chats on the Telegram page first"
                            : "Nothing available — connect WhatsApp first"}
                    </p>
                  )}
                  {pickerItems.map((item) => {
                    const label = recipientLabel(item);
                    const phone = recipientPhone(item);
                    return (
                      <label
                        key={item.jid}
                        className="flex cursor-pointer items-center gap-3 p-2.5 transition-colors hover:bg-primary/8"
                      >
                        <input
                          type="checkbox"
                          className="checkbox checkbox-sm checkbox-primary shrink-0"
                          checked={isSelected(item.jid)}
                          onChange={() => toggleRecipient(item.jid, label)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">
                            {label}
                          </span>
                          {phone && phone !== label && (
                            <span className="block truncate font-mono text-xs text-base-content/50">
                              {phone}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              {form.recipients.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {form.recipients.map((recipient) => (
                    <div
                      key={recipient.jid}
                      className="badge badge-primary gap-1"
                    >
                      {recipient.name || recipient.jid}
                      <button
                        type="button"
                        onClick={() => toggleRecipient(recipient.jid)}
                      >
                        <i className="fa-solid fa-xmark text-xs" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="form-control">
                <label
                  htmlFor="campaign-template"
                  className="label font-medium"
                >
                  Start from a template{" "}
                  <span className="text-xs font-normal text-base-content/50">
                    (optional)
                  </span>
                </label>
                <select
                  id="campaign-template"
                  className="select w-full"
                  value={form.templateId}
                  onChange={(event) => selectTemplate(event.target.value)}
                >
                  <option value="">Write a one-off message…</option>
                  {data.templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name} (v{template.version})
                    </option>
                  ))}
                </select>
                {data.templates.length === 0 && (
                  <p className="mt-1 text-xs text-base-content/50">
                    No templates yet —{" "}
                    <Link to="/templates" className="link link-primary">
                      create one
                    </Link>{" "}
                    to reuse it across campaigns.
                  </p>
                )}
              </div>

              {form.templateId && (
                <div className="rounded-box border border-base-300 bg-base-200/40 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <i className="fa-solid fa-code-branch text-primary" />
                      Version
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs gap-1"
                      onClick={detachTemplate}
                    >
                      <i className="fa-solid fa-link-slash" />
                      Detach and edit freely
                    </button>
                  </div>

                  {loadingVersions ? (
                    <span className="loading loading-spinner loading-sm" />
                  ) : (
                    <div className="max-h-44 space-y-1.5 overflow-y-auto">
                      {templateVersions.map((entry) => {
                        const meta =
                          CHANGE_TYPE_META[entry.changeType] ||
                          CHANGE_TYPE_META.update;
                        const active =
                          String(form.templateVersion) ===
                          String(entry.version);
                        return (
                          <label
                            key={entry.version}
                            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-2.5 transition-colors ${
                              active
                                ? "border-primary bg-primary/10"
                                : "border-base-300 hover:bg-base-200"
                            }`}
                          >
                            <input
                              type="radio"
                              name="template-version"
                              className="radio radio-sm radio-primary mt-0.5 shrink-0"
                              checked={active}
                              onChange={() =>
                                selectTemplateVersion(entry.version)
                              }
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm font-semibold">
                                  v{entry.version}
                                </span>
                                <span
                                  className={`badge badge-xs gap-1 ${meta.tone}`}
                                >
                                  <i className={`fa-solid ${meta.icon}`} />
                                  {meta.label}
                                </span>
                                {entry.version ===
                                  templateVersions[0]?.version && (
                                  <span className="badge badge-ghost badge-xs">
                                    current
                                  </span>
                                )}
                                <span className="text-xs text-base-content/50">
                                  {formatDateTime(entry.createdAt)}
                                </span>
                              </span>
                              <span className="mt-0.5 block truncate text-xs text-base-content/60">
                                {entry.changeSummary ||
                                  (entry.changedFields?.length
                                    ? `Changed ${entry.changedFields.join(", ")}`
                                    : "No description")}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                      {templateVersions.length === 0 && (
                        <p className="text-xs text-base-content/50">
                          This template has no recorded history yet — the
                          current content will be used.
                        </p>
                      )}
                    </div>
                  )}

                  <p className="mt-2 text-xs text-base-content/60">
                    <i className="fa-solid fa-lock" /> The campaign sends this
                    exact version. Editing the template later cannot change what
                    it delivers.
                  </p>
                </div>
              )}

              {form.templateId ? (
                <div className="form-control">
                  <span className="label font-medium">
                    Message (from v{form.templateVersion})
                  </span>
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-box border border-base-300 bg-base-200/40 p-3 font-mono text-xs">
                    {form.text || "—"}
                  </pre>
                </div>
              ) : (
                <MarkdownEditor
                  value={form.text}
                  onChange={(text) => setForm({ ...form, text })}
                  label="Message *"
                  platform={
                    form.platform === "telegram" ? "telegram" : "whatsapp"
                  }
                  rows={5}
                  placeholder="Write the message recipients will receive"
                />
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="form-control">
                  <label htmlFor="min-delay-s" className="label py-0">
                    <span className=" text-xs">Min delay (s)</span>
                  </label>
                  <input
                    id="min-delay-s"
                    type="number"
                    min="3"
                    className="input "
                    value={form.delayMinSeconds}
                    onChange={(event) =>
                      setForm({ ...form, delayMinSeconds: +event.target.value })
                    }
                  />
                </div>
                <div className="form-control">
                  <label htmlFor="max-delay-s" className="label py-0">
                    <span className=" text-xs">Max delay (s)</span>
                  </label>
                  <input
                    id="max-delay-s"
                    type="number"
                    min="3"
                    className="input "
                    value={form.delayMaxSeconds}
                    onChange={(event) =>
                      setForm({ ...form, delayMaxSeconds: +event.target.value })
                    }
                  />
                </div>
              </div>

              <div className="form-control">
                <label htmlFor="campaign-start" className="label py-0">
                  <span className=" text-xs">Scheduled start (optional)</span>
                </label>
                <input
                  id="campaign-start"
                  type="datetime-local"
                  className="input  w-full"
                  value={form.scheduledStartTime}
                  onChange={(event) =>
                    setForm({ ...form, scheduledStartTime: event.target.value })
                  }
                />
              </div>
            </div>

            <div className="modal-action">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => modal.current?.close()}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={
                  submitting ||
                  (form.platform === "telegram" && !form.telegramIdentity)
                }
                onClick={() => submit()}
              >
                {submitting && (
                  <span className="loading loading-spinner loading-xs" />
                )}
                Create Campaign
              </button>
            </div>
          </div>
          <ModalBackdrop modalRef={modal} label="Close campaign form" />
        </dialog>

        <dialog
          ref={workingHoursModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box max-w-lg border border-warning/30">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning">
                <i className="fa-solid fa-clock" />
              </span>
              <div>
                <h3 className="text-lg font-bold">Outside working hours</h3>
                <p className="mt-2 text-sm leading-6 text-base-content/70">
                  {warning?.error}
                </p>
              </div>
            </div>
            <div className="modal-action flex-col-reverse sm:flex-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => workingHoursModal.current?.close()}
              >
                Keep as draft
              </button>
              <button
                type="button"
                className="btn"
                disabled={submitting}
                onClick={() => resolveWorkingHours(false)}
              >
                Auto-adjust time
              </button>
              <button
                type="button"
                className="btn btn-warning"
                disabled={submitting}
                onClick={() => resolveWorkingHours(true)}
              >
                Send anyway
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={workingHoursModal}
            label="Keep campaign as draft"
          />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
