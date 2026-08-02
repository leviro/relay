import { useCallback, useEffect, useRef, useState } from "react";

import DashboardLayout from "../components/DashboardLayout.jsx";
import { api, apiJson } from "../lib/api.js";
import socket from "../lib/socket.js";

const SOURCE_ICONS = {
  label: "fa-tag",
  local_group: "fa-folder-open",
  manual: "fa-pen",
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
  delayMinSeconds: 3,
  delayMaxSeconds: 8,
  scheduledStartTime: "",
  recipients: [],
};

export default function Campaign() {
  const modal = useRef(null);
  const [data, setData] = useState({
    campaigns: [],
    total: 0,
    waGroups: [],
    waContacts: [],
  });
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

    socket.connect();
    socket.on("wa:campaign:progress", onProgress);
    return () => socket.off("wa:campaign:progress", onProgress);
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

  async function queueCampaign(id, bypass = false) {
    const response = await api(`/campaign/${id}/queue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bypassWorkingHours: bypass }),
    });
    const result = await response.json();

    if (!result.success && result.code === "OUTSIDE_WORKING_HOURS") {
      setWarning({ id, ...result.details, error: result.error });
      return false;
    }
    if (!result.success) throw new Error(result.error);

    setWarning(null);
    await load();
    return true;
  }

  async function submit(bypass = false) {
    if (!form.name || form.recipients.length === 0) {
      setError(
        !form.name ? "Campaign name is required" : "Add at least one recipient",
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

  async function deleteCampaign(id) {
    if (!window.confirm("Delete this campaign? This cannot be undone.")) return;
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
    setWarning(null);
    setError(null);
    modal.current?.showModal();
  }

  const pickerItems = (
    tab === "groups" ? data.waGroups : data.waContacts
  ).filter(
    (item) =>
      !search ||
      `${item.name || item.subject || ""} ${item.phone_number || ""}`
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
            <div className="overflow-x-auto">
              <table className="table table-zebra">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Recipients</th>
                    <th className="hidden md:table-cell">Progress</th>
                    <th>Status</th>
                    <th className="hidden lg:table-cell">Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.campaigns.length === 0 && (
                    <tr>
                      <td
                        colSpan="6"
                        className="text-center py-12 text-base-content/50"
                      >
                        <div className="flex items-center justify-center gap-2">
                          <i className="fa-solid fa-inbox text-4xl block" />
                          No campaigns yet. Create your first one!
                        </div>
                      </td>
                    </tr>
                  )}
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
                              <div className="font-semibold text-sm truncate">
                                {campaign.name}
                              </div>
                              <div className="text-xs text-base-content/50">
                                {campaign.messageType}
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
                          {campaign.createdAt &&
                            new Date(campaign.createdAt).toLocaleString()}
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
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <dialog ref={modal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box max-w-3xl">
            <h3 className="font-bold text-xl mb-6 flex items-center gap-2">
              <i className="fa-solid fa-plus-circle text-primary" />
              New Campaign
            </h3>

            <div className="space-y-4">
              <input
                className="input input-bordered w-full"
                placeholder="Campaign Name"
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
              />

              <div>
                <label htmlFor="recipients" className="label">
                  <span className="label-text font-medium">Recipients *</span>
                  <span className="label-text-alt">
                    {form.recipients.length} selected
                  </span>
                </label>
                <input
                  id="recipients"
                  className="input input-bordered input-sm w-full"
                  placeholder="Search contacts, groups..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>

              <div className="tabs tabs-boxed bg-base-200">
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
                  className={`tab tab-sm ${tab === "custom" ? "tab-active" : ""}`}
                  onClick={() => setTab("custom")}
                >
                  Custom Numbers
                </button>
              </div>

              {tab === "custom" ? (
                <div className="flex gap-2">
                  <input
                    className="input input-bordered flex-1"
                    value={custom}
                    placeholder="+201000000000"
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
                        : "Nothing available — connect WhatsApp first"}
                    </p>
                  )}
                  {pickerItems.map((item) => (
                    <label
                      key={item.jid}
                      className="flex items-center gap-3 p-2 hover:bg-base-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        className="checkbox checkbox-sm checkbox-primary"
                        checked={isSelected(item.jid)}
                        onChange={() =>
                          toggleRecipient(
                            item.jid,
                            item.name || item.subject || item.phone_number,
                          )
                        }
                      />
                      <span className="text-sm">
                        {item.name || item.subject || item.phone_number}
                      </span>
                    </label>
                  ))}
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

              <textarea
                className="textarea textarea-bordered h-24 w-full"
                placeholder="Type your message..."
                value={form.text}
                onChange={(event) =>
                  setForm({ ...form, text: event.target.value })
                }
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="form-control">
                  <label htmlFor="min-delay-s" className="label py-0">
                    <span className="label-text text-xs">Min delay (s)</span>
                  </label>
                  <input
                    id="min-delay-s"
                    type="number"
                    min="0"
                    className="input input-bordered"
                    value={form.delayMinSeconds}
                    onChange={(event) =>
                      setForm({ ...form, delayMinSeconds: +event.target.value })
                    }
                  />
                </div>
                <div className="form-control">
                  <label htmlFor="max-delay-s" className="label py-0">
                    <span className="label-text text-xs">Max delay (s)</span>
                  </label>
                  <input
                    id="max-delay-s"
                    type="number"
                    min="0"
                    className="input input-bordered"
                    value={form.delayMaxSeconds}
                    onChange={(event) =>
                      setForm({ ...form, delayMaxSeconds: +event.target.value })
                    }
                  />
                </div>
              </div>

              <div className="form-control">
                <label htmlFor="field" className="label py-0">
                  <span className="label-text text-xs">
                    Scheduled start (optional)
                  </span>
                </label>
                <input
                  id="field"
                  type="datetime-local"
                  className="input input-bordered w-full"
                  value={form.scheduledStartTime}
                  onChange={(event) =>
                    setForm({ ...form, scheduledStartTime: event.target.value })
                  }
                />
              </div>

              {warning && (
                <div className="alert alert-warning flex-col sm:flex-row items-start sm:items-center">
                  <div className="flex-1">
                    <b>Outside Working Hours</b>
                    <p className="text-sm">{warning.error}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => submit(false)}
                    >
                      Auto-Adjust
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-warning"
                      onClick={() => submit(true)}
                    >
                      Send Anyway
                    </button>
                  </div>
                </div>
              )}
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
                disabled={submitting}
                onClick={() => submit()}
              >
                {submitting && (
                  <span className="loading loading-spinner loading-xs" />
                )}
                Create Campaign
              </button>
            </div>
          </div>
          <form method="dialog" className="modal-backdrop">
            <button type="button">close</button>
          </form>
        </dialog>
      </div>
    </DashboardLayout>
  );
}
