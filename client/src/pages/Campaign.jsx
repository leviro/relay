import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAppDialog } from "../components/AppDialog.jsx";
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
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import ScrollTabs from "../components/ScrollTabs.jsx";
import { useToast } from "../components/Toast.jsx";
import { api, apiJson } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { chatKindKey, looksLikePhone } from "../lib/recipientIdentity.js";
import socket from "../lib/socket.js";
import { useDirectoryPage } from "../lib/useDirectoryPage.js";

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
  create: {
    key: "templates.changeCreate",
    icon: "fa-plus",
    tone: "badge-success",
  },
  update: { key: "templates.changeEdit", icon: "fa-pen", tone: "badge-info" },
  restore: {
    key: "templates.changeRestore",
    icon: "fa-clock-rotate-left",
    tone: "badge-warning",
  },
};

/**
 * The recipient's number, when they have one.
 *
 * A group, channel or newsletter is addressed by an 18-digit id, not a phone
 * number, so falling back to the JID's local part printed that id under every
 * group in the picker — technical noise the operator cannot act on and did
 * not ask for. `looksLikePhone` is the same rule the queue rows use.
 */
function recipientPhone(item) {
  const candidate =
    item.phoneNumber ||
    item.phone_number ||
    (item.jid?.includes("@") ? item.jid.split("@")[0] : item.jid) ||
    "";
  return looksLikePhone(candidate) ? candidate : "";
}

function recipientLabel(item, fallback) {
  return (
    item.name || item.notify || item.subject || recipientPhone(item) || fallback
  );
}

export default function Campaign() {
  const { t } = useTranslation();
  // Set when the page was reached as `/campaign/<id>` — from a queue row, a
  // scheduled row or the dashboard, all of which stand for a whole campaign
  // and hand it off here rather than offering a single message's verbs.
  const { campaignId } = useParams();
  const navigate = useNavigate();
  const modal = useRef(null);
  const workingHoursModal = useRef(null);
  const revisionModal = useRef(null);
  const detailsModal = useRef(null);
  const { confirm } = useAppDialog();
  const { notify } = useToast();
  const [details, setDetails] = useState(null);
  const [revision, setRevision] = useState(null);
  const [revisionText, setRevisionText] = useState("");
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
  // The picker only queries while it is on screen — there is no reason to read
  // a directory nobody is looking at.
  const [pickerOpen, setPickerOpen] = useState(false);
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
          campaign.id === event.campaignId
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

  /**
   * Open the campaign named in the URL.
   *
   * Fetched by id rather than looked up in `data.campaigns`: that list is one
   * page of twenty, so anything older would have reported itself deleted. A
   * real 404 is the only thing that says it is gone.
   *
   * `recipientLimit=1` because the dialog shows counts, not names — the full
   * list is the slowest response in the app and nothing here reads it.
   */
  useEffect(() => {
    if (!campaignId) return undefined;
    let active = true;

    apiJson(`/campaign/${campaignId}?recipientLimit=1`)
      .then((result) => {
        if (!active) return;
        setDetails(result.campaign);
        detailsModal.current?.showModal();
      })
      .catch(() => {
        if (!active) return;
        notify(t("campaign.notFound"), "error");
        navigate("/campaign", { replace: true });
      });

    return () => {
      active = false;
    };
  }, [campaignId, navigate, notify, t]);

  /**
   * Closing the dialog puts the URL back, so re-opening the same campaign from
   * the same queue row works a second time — a `/campaign/<id>` URL that stays
   * put after the dialog is gone makes the next click a no-op navigation.
   */
  useEffect(() => {
    const dialog = detailsModal.current;
    if (!dialog || !campaignId) return undefined;
    const onClose = () => navigate("/campaign", { replace: true });
    dialog.addEventListener("close", onClose);
    return () => dialog.removeEventListener("close", onClose);
  }, [campaignId, navigate]);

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
          t("campaign.templateCampaignName", {
            template:
              data.templates.find((entry) => entry.id === templateId)?.name ??
              t("campaign.templateFallback"),
          }),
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
      setPickerOpen(false);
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
          ? t("campaign.nameRequired")
          : !form.text.trim()
            ? t("campaign.messageRequired")
            : form.recipients.length === 0
              ? t("campaign.recipientRequired")
              : t("campaign.identityRequired"),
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
        setPickerOpen(false);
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
      title: t("campaign.deleteTitle"),
      message: t("campaign.deleteBody"),
      confirmLabel: t("campaign.deleteConfirm"),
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

  /**
   * How many of a campaign's delivered messages are still inside WhatsApp's
   * windows. The counts need the recipients array, which the campaign *list*
   * deliberately never loads — tens of thousands of sub-documents per row — so
   * they are fetched from the detail endpoint on demand, with the recipient
   * page shrunk to nothing since only the aggregate is wanted here.
   */
  async function loadRevisionInfo(campaign) {
    const detail = await apiJson(
      `/campaign/${campaign.id}?recipientLimit=1&recipientOffset=0`,
    );
    return detail.campaign?.revision || {};
  }

  async function openRevisionEdit(campaign) {
    try {
      const info = await loadRevisionInfo(campaign);
      if (info.personalized) {
        setError(t("campaign.editPersonalized"));
        return;
      }
      if (!info.editable && !info.pending) {
        setError(t("campaign.editWindowClosed"));
        return;
      }
      setRevision({ campaign, info });
      setRevisionText(campaign.text || "");
      revisionModal.current?.showModal();
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitRevisionEdit() {
    if (!revisionText.trim()) {
      notify(t("campaign.editEmpty"), "error");
      return;
    }
    const { campaign } = revision;
    revisionModal.current?.close();
    try {
      const result = await apiJson(`/campaign/${campaign.id}/message`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: revisionText }),
      });
      notify(
        t("campaign.editApplied", {
          count: result.queued + result.rewritten,
        }),
        "success",
      );
      await load();
    } catch (err) {
      setError(err.message);
      notify(err.message, "error");
    }
  }

  async function revokeCampaign(campaign) {
    try {
      const info = await loadRevisionInfo(campaign);
      if (!info.revocable) {
        setError(t("campaign.revokeWindowClosed"));
        return;
      }
      const accepted = await confirm({
        title: t("campaign.revokeTitle"),
        message: t("campaign.revokeBody", { count: info.revocable }),
        confirmLabel: t("campaign.revokeConfirm"),
        tone: "danger",
      });
      if (!accepted) return;

      const result = await apiJson(`/campaign/${campaign.id}/message`, {
        method: "DELETE",
      });
      notify(t("campaign.revokeQueued", { count: result.queued }), "success");
      await load();
    } catch (err) {
      setError(err.message);
      notify(err.message, "error");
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
    setPickerOpen(true);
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

  // Which directory the picker is showing. The tabs and the platform choose
  // it; the search box narrows it — on the server, where the index is. This
  // used to be every contact, group, channel and Telegram chat the account
  // had, loaded with the page and filtered in this component.
  const pickerKind =
    form.platform === "telegram"
      ? form.telegramIdentity === "personal"
        ? "telegram_user_chat"
        : "telegram_chat"
      : tab === "groups"
        ? "group"
        : tab === "channels"
          ? "channel"
          : "contact";
  // Both the bot directory and the personal dialog list spell a broadcast
  // channel "channel", so one narrowing covers either source.
  const pickerSubKind =
    form.platform === "telegram"
      ? tab === "channels"
        ? "channel"
        : "chat"
      : undefined;
  const pickerEnabled =
    pickerOpen &&
    (form.platform !== "telegram" || Boolean(form.telegramIdentity));

  const { items: pickerPage, loading: pickerLoading } = useDirectoryPage(
    pickerKind,
    search,
    { enabled: pickerEnabled, subKind: pickerSubKind },
  );
  // The rest of this component speaks `{jid, name}`; the server speaks picker
  // options. One mapping here rather than four shapes downstream.
  const pickerItems = pickerPage.map((option) => ({
    jid: option.value,
    name: option.label,
    phoneNumber: option.meta,
  }));

  const stats = [
    {
      key: "campaign.statTotal",
      value: data.total,
      icon: "fa-list-check",
      color: "",
    },
    {
      key: "campaignStatus.queued",
      value: data.campaigns.filter((c) =>
        ["queued", "running"].includes(c.status),
      ).length,
      icon: "fa-clock",
      color: "text-warning",
    },
    {
      key: "campaignStatus.done",
      value: data.campaigns.filter((c) => c.status === "done").length,
      icon: "fa-check-circle",
      color: "text-success",
    },
    {
      key: "campaignStatus.failed",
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
              {t("nav.campaigns")}
            </h1>
            <p className="text-base-content/60 mt-1">
              {t("campaign.subtitle")}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary gap-2 w-full md:w-auto"
            onClick={openModal}
          >
            <i className="fa-solid fa-plus" />
            {t("campaign.newCampaign")}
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
              key={stat.key}
              className="stat rounded-xl border border-base-200 bg-base-100 p-3 shadow-sm sm:p-4"
            >
              <div className={`stat-figure ${stat.color || "text-primary"}`}>
                <i className={`fa-solid ${stat.icon} text-2xl`} />
              </div>
              <div className="stat-title text-xs">{t(stat.key)}</div>
              <div className={`stat-value text-2xl ${stat.color}`}>
                {formatCount(stat.value)}
              </div>
            </div>
          ))}
        </div>

        <div className="card bg-base-100 shadow-xl border border-base-200">
          <div className="card-body p-0">
            <DataTable
              columns={[
                t("campaign.column"),
                t("campaign.recipients"),
                {
                  label: t("campaign.progress"),
                  className: "hidden md:table-cell",
                },
                t("common.status"),
                {
                  label: t("queue.created"),
                  className: "hidden lg:table-cell",
                },
                t("common.actions"),
              ]}
              empty={data.campaigns.length === 0}
              emptyIcon="fa-bullhorn"
              emptyText={t("campaign.empty")}
              tableClassName="table table-zebra"
            >
              {data.campaigns.map((campaign) => {
                const percent =
                  progress[campaign.id]?.progress ??
                  (campaign.status === "done" ? 100 : 0);
                return (
                  <tr
                    key={campaign.id}
                    className={`hover ${CLICKABLE_ROW_CLASS}`}
                    {...rowClickProps(() => {
                      setDetails(campaign);
                      detailsModal.current?.showModal();
                    })}
                  >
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
                                  ? `Telegram (${
                                      campaign.telegramIdentity === "personal"
                                        ? t("campaign.personalAccount")
                                        : t("campaign.bot")
                                    })`
                                  : "WhatsApp"
                              }
                            />
                            <div className="font-semibold text-sm truncate">
                              {campaign.name}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs text-base-content/50">
                            <span>
                              {t(`messageType.${campaign.messageType}`, {
                                defaultValue: campaign.messageType,
                              })}
                            </span>
                            {campaign.templateId && (
                              <span
                                className="badge badge-outline badge-xs gap-1 font-mono"
                                title={t("campaign.pinnedTo", {
                                  version: campaign.templateVersion,
                                  template:
                                    data.templates.find(
                                      (entry) =>
                                        entry.id === campaign.templateId,
                                    )?.name ?? t("campaign.deletedTemplate"),
                                })}
                              >
                                <i className="fa-solid fa-code-branch" />
                                {data.templates.find(
                                  (entry) => entry.id === campaign.templateId,
                                )?.name ?? t("campaign.templateFallback")}{" "}
                                {t("templates.versionShort", {
                                  version: formatCount(
                                    campaign.templateVersion,
                                  ),
                                })}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="font-mono text-sm whitespace-nowrap">
                      <span dir="ltr">
                        <span className="text-success">
                          {formatCount(campaign.sentCount || 0)}
                        </span>{" "}
                        / {formatCount(campaign.totalRecipients || 0)}
                      </span>
                      {campaign.failedCount > 0 && (
                        <span className="text-error ms-1">
                          (
                          {t("campaign.failedCount", {
                            count: campaign.failedCount,
                          })}
                          )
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
                        <span className="text-xs">
                          {t("session.percent", {
                            value: formatCount(percent),
                          })}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span
                        className={`badge badge-sm ${STATUS_BADGE[campaign.status] || "badge-ghost"}`}
                      >
                        {t(`campaignStatus.${campaign.status}`, {
                          defaultValue: campaign.status,
                        })}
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
                              queueCampaign(campaign.id).catch((err) =>
                                setError(err.message),
                              )
                            }
                          >
                            <i className="fa-solid fa-play" />
                            {t("campaign.queue")}
                          </button>
                        )}
                        {/* WhatsApp only: this app never stored Telegram's
                            message ids, so there is nothing to address there.
                            Editing is offered from the moment a campaign is
                            queued — that is when correcting a typo is cheapest,
                            because the untouched recipients simply receive the
                            fixed text. Recalling needs something delivered. */}
                        {campaign.platform !== "telegram" &&
                          ["queued", "running", "done"].includes(
                            campaign.status,
                          ) && (
                            <>
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost"
                                title={t("campaign.editSent")}
                                onClick={() => openRevisionEdit(campaign)}
                              >
                                <i className="fa-solid fa-pen text-primary" />
                              </button>
                              {campaign.sentCount > 0 && (
                                <button
                                  type="button"
                                  className="btn btn-xs btn-ghost"
                                  title={t("campaign.revoke")}
                                  onClick={() => revokeCampaign(campaign)}
                                >
                                  <i className="fa-solid fa-rotate-left text-warning" />
                                </button>
                              )}
                            </>
                          )}
                        {["draft", "done", "failed"].includes(
                          campaign.status,
                        ) && (
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost text-error"
                            onClick={() => deleteCampaign(campaign.id)}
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
              {t("campaign.newCampaign")}
            </h3>

            <div className="space-y-4">
              <div className="form-control">
                <label htmlFor="campaign-name" className="label font-medium">
                  {t("campaign.name")} <span className="text-error">*</span>
                </label>
                <input
                  autoComplete="off"
                  id="campaign-name"
                  className="input w-full"
                  placeholder={t("campaign.namePlaceholder")}
                  value={form.name}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                  required
                />
              </div>

              <div className="form-control">
                <span className="label font-medium">
                  {t("campaign.platform")}
                </span>
                <ScrollTabs
                  ariaLabel={t("campaign.platform")}
                  size="sm"
                  className="bg-base-200"
                  value={form.platform}
                  onChange={setPlatform}
                  items={[
                    {
                      value: "whatsapp",
                      label: "WhatsApp",
                      icon: "fa-whatsapp",
                      brand: true,
                    },
                    {
                      value: "telegram",
                      label: "Telegram",
                      icon: "fa-telegram",
                      brand: true,
                    },
                  ]}
                />
              </div>

              {form.platform === "telegram" && (
                <div className="form-control">
                  <span className="label font-medium">
                    {t("campaign.sendFrom")}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!data.telegramBotConnected}
                      title={
                        !data.telegramBotConnected
                          ? t("campaign.connectBotFirst")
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
                      {t("campaign.bot")}
                    </button>
                    <button
                      type="button"
                      disabled={!data.telegramPersonalConnected}
                      title={
                        !data.telegramPersonalConnected
                          ? t("campaign.connectPersonalFirst")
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
                      {t("campaign.personalAccount")}
                    </button>
                  </div>
                  {!data.telegramBotConnected &&
                    !data.telegramPersonalConnected && (
                      <p className="mt-1 text-xs text-warning">
                        <i className="fa-solid fa-triangle-exclamation" />{" "}
                        {t("campaign.neitherConnected")}{" "}
                        <Link to="/session" className="link">
                          {t("nav.connections")}
                        </Link>
                        .
                      </p>
                    )}
                </div>
              )}

              <div>
                <label htmlFor="recipients" className="label">
                  <span className=" font-medium">
                    {t("campaign.recipients")} *
                  </span>
                  <span className="text-sm">
                    {t("common.selectedCount", {
                      count: form.recipients.length,
                    })}
                  </span>
                </label>
                <input
                  autoComplete="off"
                  id="recipients"
                  className="input  input-sm w-full"
                  placeholder={t("campaign.searchRecipients")}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>

              {/* Which directory the recipients come from. The set differs
                  per platform, and "Custom" is always last. */}
              <ScrollTabs
                ariaLabel={t("campaign.recipients")}
                size="sm"
                className="bg-base-200"
                value={tab}
                onChange={setTab}
                items={[
                  ...(form.platform === "telegram"
                    ? [
                        { value: "chats", label: t("campaign.chats") },
                        { value: "channels", label: t("campaign.channels") },
                      ]
                    : [
                        { value: "groups", label: t("campaign.groups") },
                        { value: "contacts", label: t("nav.contacts") },
                        { value: "channels", label: t("campaign.channels") },
                      ]),
                  {
                    value: "custom",
                    label:
                      form.platform === "telegram"
                        ? t("campaign.customChatId")
                        : t("campaign.customNumbers"),
                  },
                ]}
              />

              {tab === "custom" ? (
                <div className="flex gap-2">
                  <input
                    autoComplete="off"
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
                    {t("common.add")}
                  </button>
                </div>
              ) : (
                <div className="max-h-40 overflow-y-auto border border-base-200 rounded-lg divide-y">
                  {pickerLoading && pickerItems.length === 0 && (
                    <p className="flex items-center justify-center gap-2 p-3 text-sm text-base-content/50">
                      <span className="loading loading-spinner loading-xs" />
                      {t("select.searching")}
                    </p>
                  )}
                  {!pickerLoading && pickerItems.length === 0 && (
                    <p className="p-3 text-sm text-base-content/50 text-center">
                      {search
                        ? t("select.noMatches")
                        : form.platform === "telegram" && !form.telegramIdentity
                          ? t("campaign.chooseIdentityFirst")
                          : form.platform === "telegram"
                            ? t("campaign.noTelegramChats")
                            : t("campaign.noWhatsApp")}
                    </p>
                  )}
                  {pickerItems.map((item) => {
                    // Never the JID: an unnamed group reads as "Group", not as
                    // the eighteen digits that address it.
                    const label = recipientLabel(
                      item,
                      t(chatKindKey(item.jid)),
                    );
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
                      {recipient.name || t(chatKindKey(recipient.jid))}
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
                  {t("campaign.startFromTemplate")}{" "}
                  <span className="text-xs font-normal text-base-content/50">
                    ({t("common.optional")})
                  </span>
                </label>
                <select
                  id="campaign-template"
                  className="select w-full"
                  value={form.templateId}
                  onChange={(event) => selectTemplate(event.target.value)}
                >
                  <option value="">{t("campaign.oneOffMessage")}</option>
                  {data.templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name} (
                      {t("templates.versionShort", {
                        version: formatCount(template.version),
                      })}
                      )
                    </option>
                  ))}
                </select>
                {data.templates.length === 0 && (
                  <p className="mt-1 text-xs text-base-content/50">
                    {t("campaign.noTemplatesBefore")}{" "}
                    <Link to="/templates" className="link link-primary">
                      {t("campaign.noTemplatesLink")}
                    </Link>{" "}
                    {t("campaign.noTemplatesAfter")}
                  </p>
                )}
              </div>

              {form.templateId && (
                <div className="rounded-box border border-base-300 bg-base-200/40 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <i className="fa-solid fa-code-branch text-primary" />
                      {t("campaign.version")}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs gap-1"
                      onClick={detachTemplate}
                    >
                      <i className="fa-solid fa-link-slash" />
                      {t("campaign.detach")}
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
                                  {t("templates.versionShort", {
                                    version: formatCount(entry.version),
                                  })}
                                </span>
                                <span
                                  className={`badge badge-xs gap-1 ${meta.tone}`}
                                >
                                  <i className={`fa-solid ${meta.icon}`} />
                                  {t(meta.key)}
                                </span>
                                {entry.version ===
                                  templateVersions[0]?.version && (
                                  <span className="badge badge-ghost badge-xs">
                                    {t("templates.current")}
                                  </span>
                                )}
                                <span className="text-xs text-base-content/50">
                                  {formatDateTime(entry.createdAt)}
                                </span>
                              </span>
                              <span className="mt-0.5 block truncate text-xs text-base-content/60">
                                {entry.changeSummary ||
                                  (entry.changedFields?.length
                                    ? t("campaign.changedFields", {
                                        fields: entry.changedFields.join(
                                          t("common.listSeparator"),
                                        ),
                                      })
                                    : t("campaign.noDescription"))}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                      {templateVersions.length === 0 && (
                        <p className="text-xs text-base-content/50">
                          {t("campaign.noVersionHistory")}
                        </p>
                      )}
                    </div>
                  )}

                  <p className="mt-2 text-xs text-base-content/60">
                    <i className="fa-solid fa-lock" />{" "}
                    {t("campaign.pinnedHint")}
                  </p>
                </div>
              )}

              {form.templateId ? (
                <div className="form-control">
                  <span className="label font-medium">
                    {t("campaign.messageFromVersion", {
                      version: form.templateVersion,
                    })}
                  </span>
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-box border border-base-300 bg-base-200/40 p-3 font-mono text-xs">
                    {form.text || "—"}
                  </pre>
                </div>
              ) : (
                <MarkdownEditor
                  value={form.text}
                  onChange={(text) => setForm({ ...form, text })}
                  label={`${t("common.message")} *`}
                  platform={
                    form.platform === "telegram" ? "telegram" : "whatsapp"
                  }
                  rows={5}
                  placeholder={t("campaign.messagePlaceholder")}
                />
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="form-control">
                  <label htmlFor="min-delay-s" className="label py-0">
                    <span className=" text-xs">{t("templates.minDelay")}</span>
                  </label>
                  <input
                    autoComplete="off"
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
                    <span className=" text-xs">{t("templates.maxDelay")}</span>
                  </label>
                  <input
                    autoComplete="off"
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
                  <span className=" text-xs">
                    {t("campaign.scheduledStart")}
                  </span>
                </label>
                <input
                  autoComplete="off"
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
                onClick={() => {
                  setPickerOpen(false);
                  modal.current?.close();
                }}
              >
                {t("common.cancel")}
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
                {t("campaign.createCampaign")}
              </button>
            </div>
          </div>
          <ModalBackdrop modalRef={modal} label={t("campaign.closeForm")} />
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
                <h3 className="text-lg font-bold">
                  {t("campaign.outsideHours")}
                </h3>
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
                {t("campaign.keepDraft")}
              </button>
              <button
                type="button"
                className="btn"
                disabled={submitting}
                onClick={() => resolveWorkingHours(false)}
              >
                {t("campaign.autoAdjust")}
              </button>
              <button
                type="button"
                className="btn btn-warning"
                disabled={submitting}
                onClick={() => resolveWorkingHours(true)}
              >
                {t("campaign.sendAnyway")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={workingHoursModal}
            label={t("campaign.keepDraft")}
          />
        </dialog>

        <dialog
          ref={revisionModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box max-w-2xl">
            <h3 className="font-bold text-lg flex items-center gap-2">
              <i className="fa-solid fa-pen text-primary" />
              {t("campaign.editSent")}
            </h3>
            <p className="text-sm text-base-content/70 mt-1">
              {t("campaign.editSentHint", {
                count: revision?.info?.editable || 0,
              })}
            </p>
            {revision?.info?.pending > 0 && (
              <p className="text-sm text-base-content/70 mt-1">
                {t("campaign.editPendingHint", {
                  count: revision.info.pending,
                })}
              </p>
            )}
            <div className="mt-4">
              <MarkdownEditor
                value={revisionText}
                onChange={setRevisionText}
                rows={5}
                platform="whatsapp"
                label={t("campaign.editLabel")}
              />
            </div>
            <div className="modal-action">
              <button
                type="button"
                className="btn"
                onClick={() => revisionModal.current?.close()}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="btn btn-primary gap-2"
                onClick={submitRevisionEdit}
              >
                <i className="fa-solid fa-check" />
                {t("common.save")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={revisionModal}
            label={t("campaign.closeEdit")}
          />
        </dialog>

        <DetailsDialog
          modalRef={detailsModal}
          title={t("campaign.detailsTitle")}
          icon="fa-bullhorn"
        >
          {details && (
            <>
              <p className="flex items-center gap-2 text-sm font-medium">
                <i
                  className={`fa-brands ${details.platform === "telegram" ? "fa-telegram text-info" : "fa-whatsapp text-success"}`}
                />
                <span className="min-w-0 truncate">{details.name}</span>
                <span
                  className={`badge badge-sm ms-auto ${STATUS_BADGE[details.status] || "badge-ghost"}`}
                >
                  {t(`campaignStatus.${details.status}`, {
                    defaultValue: details.status,
                  })}
                </span>
              </p>

              <DetailRow label={t("details.technicalId")} value={details.id} />

              <DetailText
                label={t("details.description")}
                value={details.description}
              />
              <DetailText label={t("details.message")} value={details.text} />
              <DetailText
                label={t("details.caption")}
                value={details.caption}
              />

              <DetailFacts
                items={[
                  {
                    label: t("details.platform"),
                    value:
                      details.platform === "telegram"
                        ? `Telegram — ${
                            details.telegramIdentity === "personal"
                              ? t("campaign.personalAccount")
                              : t("campaign.bot")
                          }`
                        : "WhatsApp",
                  },
                  {
                    label: t("details.type"),
                    value: t(`messageType.${details.messageType}`, {
                      defaultValue: details.messageType,
                    }),
                  },
                  {
                    label: t("campaign.recipients"),
                    value: (
                      <>
                        <span dir="ltr">
                          {formatCount(details.sentCount || 0)} /{" "}
                          {formatCount(details.totalRecipients || 0)}
                        </span>
                        {details.failedCount > 0 && (
                          <span className="text-error ms-1">
                            (
                            {t("campaign.failedCount", {
                              count: details.failedCount,
                            })}
                            )
                          </span>
                        )}
                      </>
                    ),
                  },
                  {
                    label: t("details.template"),
                    value: details.templateId
                      ? t("campaign.pinnedTo", {
                          version: formatCount(details.templateVersion),
                          template:
                            data.templates.find(
                              (entry) => entry.id === details.templateId,
                            )?.name ?? t("campaign.deletedTemplate"),
                        })
                      : null,
                  },
                  {
                    label: t("details.scheduledFor"),
                    value: details.scheduledStartTime
                      ? formatDateTime(details.scheduledStartTime)
                      : null,
                  },
                  {
                    label: t("details.created"),
                    value: details.createdAt
                      ? `${formatDateTime(details.createdAt)}${
                          details.createdBy ? ` — ${details.createdBy}` : ""
                        }`
                      : null,
                  },
                  {
                    label: t("details.updated"),
                    value: details.updatedAt
                      ? formatDateTime(details.updatedAt)
                      : null,
                  },
                ]}
              />
            </>
          )}
        </DetailsDialog>
      </div>
    </DashboardLayout>
  );
}
