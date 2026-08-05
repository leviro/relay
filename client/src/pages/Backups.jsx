import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import ToastHost, { useToast } from "../components/Toast.jsx";
import { api, apiJson } from "../lib/api.js";
import { formatDateTime } from "../lib/date.js";
import { previewDestination } from "../lib/pathTemplate.js";
import socket from "../lib/socket.js";

const PROVIDERS = [
  {
    key: "s3",
    label: "Amazon S3",
    icon: "fa-aws",
    brand: true,
    blurb: "Any AWS region. Leave the endpoint blank to use AWS's own.",
  },
  {
    key: "r2",
    label: "Cloudflare R2",
    icon: "fa-cloudflare",
    brand: true,
    blurb:
      "S3-compatible. Use the R2 endpoint from your Cloudflare dashboard and leave the region as auto.",
  },
  {
    key: "gdrive",
    label: "Google Drive",
    icon: "fa-google-drive",
    brand: true,
    blurb:
      "Authorised through your own Google Cloud OAuth client. The app only ever sees files it created itself.",
  },
];

/** Per-provider credential form. `secret` fields are never sent back to us. */
const CREDENTIAL_FORM = {
  s3: [
    { key: "accessKeyId", label: "Access key ID", secret: true },
    { key: "secretAccessKey", label: "Secret access key", secret: true },
    { key: "bucket", label: "Bucket", required: true },
    { key: "region", label: "Region", placeholder: "eu-central-1" },
    {
      key: "endpoint",
      label: "Endpoint (optional)",
      placeholder: "https://s3.eu-central-1.amazonaws.com",
    },
  ],
  r2: [
    { key: "accessKeyId", label: "Access key ID", secret: true },
    { key: "secretAccessKey", label: "Secret access key", secret: true },
    { key: "bucket", label: "Bucket", required: true },
    { key: "region", label: "Region", placeholder: "auto" },
    {
      key: "endpoint",
      label: "Endpoint",
      required: true,
      placeholder: "https://<account>.r2.cloudflarestorage.com",
    },
  ],
  gdrive: [
    { key: "clientId", label: "OAuth client ID" },
    { key: "clientSecret", label: "OAuth client secret", secret: true },
    {
      key: "folderId",
      label: "Parent folder ID (optional)",
      placeholder: "Leave blank for My Drive's root",
    },
  ],
};

const CRON_PRESETS = [
  { label: "Every hour", cron: "0 * * * *" },
  { label: "Daily at 03:00", cron: "0 3 * * *" },
  { label: "Daily at midnight", cron: "0 0 * * *" },
  { label: "Weekly (Sunday 03:00)", cron: "0 3 * * 0" },
  { label: "Monthly (1st, 03:00)", cron: "0 3 1 * *" },
];

const STATUS_BADGE = {
  never: "badge-ghost",
  running: "badge-warning",
  success: "badge-success",
  failed: "badge-error",
};

const EMPTY_FORM = {
  name: "",
  provider: "s3",
  enabled: true,
  pathTemplate: "wa-scheduler/{{YYYY}}/{{MM}}",
  nameTemplate: "backup-{{datetime}}.tar.gz",
  contents: { database: true, gallery: true, uploads: false },
  schedule: { enabled: true, cron: "0 3 * * *", timezone: "UTC" },
  retentionDays: 30,
  credentials: {},
};

function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = bytes === 0 ? 0 : Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatDuration(ms) {
  if (!ms) return "—";
  if (ms < 1000) return `${ms} ms`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** The device's IANA zone, so the schedule defaults to where the operator is. */
function localTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export default function Backups() {
  const formModal = useRef(null);
  const tokensModal = useRef(null);
  const { confirm } = useAppDialog();
  const { toasts, notify, dismiss } = useToast();

  const [data, setData] = useState({
    destinations: [],
    runs: [],
    tokens: [],
    googleRedirectUri: "",
  });
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const result = await apiJson("/backups");
      setData({
        destinations: result.destinations || [],
        runs: result.runs || [],
        tokens: result.tokens || [],
        googleRedirectUri: result.googleRedirectUri || "",
      });
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Backups run in the worker, so the page learns how one went from the event
  // rather than by polling — a full archive can take minutes.
  useEffect(() => {
    socket.connect();
    const onProgress = (event) => {
      if (event?.status === "success") notify("Backup completed", "success");
      if (event?.status === "failed") {
        notify(`Backup failed: ${event.error}`, "error");
      }
      load();
    };
    socket.on("backup:progress", onProgress);
    return () => socket.off("backup:progress", onProgress);
  }, [load, notify]);

  const preview = useMemo(
    () =>
      previewDestination(form.pathTemplate, form.nameTemplate, {
        name: form.name || "backup",
      }),
    [form.pathTemplate, form.nameTemplate, form.name],
  );

  function openCreate() {
    setForm({
      ...EMPTY_FORM,
      schedule: { ...EMPTY_FORM.schedule, timezone: localTimezone() },
    });
    setEditingId(null);
    setError(null);
    formModal.current?.showModal();
  }

  function openEdit(destination) {
    setForm({
      name: destination.name,
      provider: destination.provider,
      enabled: destination.enabled,
      pathTemplate: destination.pathTemplate,
      nameTemplate: destination.nameTemplate,
      contents: { ...destination.contents },
      schedule: { ...destination.schedule },
      retentionDays: destination.retentionDays,
      // Secrets are never sent to the browser, so the form starts blank and
      // the server treats a blank field as "keep what is stored".
      credentials: Object.fromEntries(
        CREDENTIAL_FORM[destination.provider]
          .filter((field) => !field.secret)
          .map((field) => [
            field.key,
            destination.credentialHints?.[field.key] ?? "",
          ]),
      ),
    });
    setEditingId(destination.id);
    setError(null);
    formModal.current?.showModal();
  }

  async function mutate(path, options, successMessage) {
    setBusy(true);
    try {
      const response = await api(path, options);
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      if (successMessage) notify(result.message || successMessage, "success");
      await load();
      return result.data;
    } catch (err) {
      notify(err.message, "error");
      setError(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    const payload = { ...form, retentionDays: Number(form.retentionDays) || 0 };
    const result = await mutate(
      editingId ? `/backups/${editingId}` : "/backups",
      {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      editingId ? "Destination updated" : "Destination created",
    );
    if (result) formModal.current?.close();
  }

  async function remove(destination) {
    const accepted = await confirm({
      title: `Delete "${destination.name}"?`,
      message:
        "The schedule stops and the configuration is deleted. Backups already uploaded to this destination are left where they are.",
      confirmLabel: "Delete destination",
      tone: "danger",
    });
    if (!accepted) return;
    await mutate(
      `/backups/${destination.id}`,
      { method: "DELETE" },
      "Destination removed",
    );
  }

  /**
   * Save the OAuth client, then hand the operator to Google's consent screen
   * in a new tab. The callback stores the refresh token server-side, so this
   * page just reloads when they come back.
   */
  async function authorizeGoogle() {
    if (!editingId) {
      notify("Save the destination first, then authorise", "error");
      return;
    }
    const result = await mutate(`/backups/${editingId}/oauth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientId: form.credentials.clientId,
        clientSecret: form.credentials.clientSecret,
      }),
    });
    if (result?.url) window.open(result.url, "_blank", "noopener");
  }

  const providerMeta = PROVIDERS.find((entry) => entry.key === form.provider);
  const credentialFields = CREDENTIAL_FORM[form.provider] ?? [];

  return (
    <DashboardLayout>
      <ToastHost toasts={toasts} onDismiss={dismiss} />
      <div className="w-full py-2 sm:py-4">
        <header className="mb-6 flex flex-col justify-between gap-4 md:mb-8 md:flex-row md:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-shield-halved text-primary" />
              Backups
            </h1>
            <p className="mt-1 text-base-content/60">
              Scheduled copies of the database and the media gallery, uploaded
              off-site as a single <code>.tar.gz</code>.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary w-full gap-2 md:w-auto"
            onClick={openCreate}
          >
            <i className="fa-solid fa-plus" />
            New destination
          </button>
        </header>

        {error && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label="Dismiss error"
              onClick={() => setError(null)}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        )}

        <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {data.destinations.length === 0 && (
            <div className="col-span-full rounded-box border border-dashed border-base-300 p-10 text-center">
              <i className="fa-solid fa-cloud-arrow-up mb-3 block text-5xl opacity-25" />
              <p className="font-medium">No backup destination yet</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-base-content/60">
                Nothing outside this server holds a copy of your contacts,
                campaigns or saved media. Add a destination to change that.
              </p>
            </div>
          )}

          {data.destinations.map((destination) => {
            const meta = PROVIDERS.find(
              (entry) => entry.key === destination.provider,
            );
            return (
              <div
                key={destination.id}
                className="card border border-base-300 bg-base-100 shadow"
              >
                <div className="card-body gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <i
                        className={`fa-brands ${meta?.icon || "fa-cloud"} text-2xl text-primary`}
                      />
                      <div>
                        <p className="font-semibold">{destination.name}</p>
                        <p className="text-xs text-base-content/60">
                          {meta?.label || destination.provider}
                          {destination.credentialHints?.bucket
                            ? ` · ${destination.credentialHints.bucket}`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`badge badge-sm ${STATUS_BADGE[destination.lastStatus]}`}
                      >
                        {destination.lastStatus}
                      </span>
                      <input
                        type="checkbox"
                        className="toggle toggle-sm toggle-primary"
                        aria-label={`${destination.enabled ? "Disable" : "Enable"} ${destination.name}`}
                        checked={destination.enabled}
                        onChange={() =>
                          mutate(
                            `/backups/${destination.id}`,
                            {
                              method: "PUT",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                enabled: !destination.enabled,
                              }),
                            },
                            destination.enabled
                              ? "Destination disabled"
                              : "Destination enabled",
                          )
                        }
                      />
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                    <dt className="text-base-content/50">Contains</dt>
                    <dd>
                      {[
                        destination.contents.database && "database",
                        destination.contents.gallery && "gallery",
                        destination.contents.uploads && "uploads",
                      ]
                        .filter(Boolean)
                        .join(", ") || "nothing selected"}
                    </dd>
                    <dt className="text-base-content/50">Schedule</dt>
                    <dd className="font-mono">
                      {destination.schedule.enabled
                        ? `${destination.schedule.cron} (${destination.schedule.timezone})`
                        : "manual only"}
                    </dd>
                    <dt className="text-base-content/50">Next run</dt>
                    <dd>
                      {destination.nextRunAt
                        ? formatDateTime(destination.nextRunAt)
                        : "—"}
                    </dd>
                    <dt className="text-base-content/50">Last run</dt>
                    <dd>
                      {destination.lastRunAt
                        ? `${formatDateTime(destination.lastRunAt)} · ${formatBytes(destination.lastSizeBytes)}`
                        : "never"}
                    </dd>
                    <dt className="text-base-content/50">Keeps</dt>
                    <dd>
                      {destination.retentionDays > 0
                        ? `${destination.retentionDays} days`
                        : "everything"}
                    </dd>
                  </dl>

                  {destination.lastError && (
                    <p className="rounded-box bg-error/10 p-2 text-xs text-error">
                      <i className="fa-solid fa-triangle-exclamation" />{" "}
                      {destination.lastError}
                    </p>
                  )}

                  <div className="card-actions mt-1 flex-wrap gap-2 border-t border-base-200 pt-3">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm gap-2"
                      disabled={busy || !destination.enabled}
                      onClick={() =>
                        mutate(
                          `/backups/${destination.id}/run`,
                          { method: "POST" },
                          "Backup started",
                        )
                      }
                    >
                      <i className="fa-solid fa-cloud-arrow-up" />
                      Back up now
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm gap-2"
                      disabled={busy}
                      onClick={() =>
                        mutate(
                          `/backups/${destination.id}/test`,
                          { method: "POST" },
                          "Connection OK",
                        )
                      }
                    >
                      <i className="fa-solid fa-plug-circle-check" />
                      Test
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm gap-2"
                      onClick={() => openEdit(destination)}
                    >
                      <i className="fa-solid fa-pen" />
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm gap-2 text-error"
                      onClick={() => remove(destination)}
                    >
                      <i className="fa-solid fa-trash" />
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="card border border-base-300 bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title text-lg">Recent runs</h2>
            <p className="mb-2 text-xs text-base-content/60">
              Every attempt is recorded, including the ones that failed — a
              backup that quietly stopped working is the failure nobody notices.
            </p>
            <DataTable
              columns={[
                "Started",
                "Destination",
                "Status",
                { label: "Size", className: "hidden sm:table-cell" },
                { label: "Contents", className: "hidden md:table-cell" },
                { label: "Took", className: "hidden lg:table-cell" },
              ]}
              empty={data.runs.length === 0}
              emptyIcon="fa-clock-rotate-left"
              emptyText="No backups have run yet"
              containerClassName="overflow-x-auto w-full"
              tableClassName="table table-zebra table-sm w-full"
            >
              {data.runs.map((run) => (
                <tr key={run.id} className="hover">
                  <td className="whitespace-nowrap text-sm">
                    {formatDateTime(run.startedAt)}
                    <span className="ms-1 badge badge-ghost badge-xs">
                      {run.trigger}
                    </span>
                  </td>
                  <td className="text-sm">{run.destinationName}</td>
                  <td>
                    <span
                      className={`badge badge-sm ${STATUS_BADGE[run.status]}`}
                    >
                      {run.status}
                    </span>
                    {run.error && (
                      <p className="mt-1 max-w-[280px] truncate text-xs text-error">
                        {run.error}
                      </p>
                    )}
                  </td>
                  <td className="hidden sm:table-cell text-sm">
                    {formatBytes(run.sizeBytes)}
                    {run.pruned && (
                      <span
                        className="ms-1 badge badge-ghost badge-xs"
                        title="This copy has since been deleted by the retention window"
                      >
                        expired
                      </span>
                    )}
                  </td>
                  <td className="hidden md:table-cell text-xs text-base-content/60">
                    {run.status === "success"
                      ? `${run.documentCount ?? 0} docs · ${run.fileCount ?? 0} files`
                      : "—"}
                  </td>
                  <td className="hidden lg:table-cell text-xs">
                    {formatDuration(run.durationMs)}
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>
        </div>

        <dialog ref={formModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box max-w-2xl">
            <form onSubmit={save} className="space-y-4">
              <h3 className="text-lg font-bold">
                {editingId ? "Edit destination" : "New backup destination"}
              </h3>

              <div className="form-control">
                <label htmlFor="backup-name" className="label font-medium">
                  Name <span className="text-error">*</span>
                </label>
                <input
                  id="backup-name"
                  className="input w-full"
                  placeholder="Nightly off-site"
                  value={form.name}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                  required
                />
              </div>

              <div className="form-control">
                <span className="label font-medium">Provider</span>
                <div role="tablist" className="tabs tabs-box">
                  {PROVIDERS.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      role="tab"
                      aria-selected={form.provider === entry.key}
                      className={`tab gap-2 ${form.provider === entry.key ? "tab-active" : ""}`}
                      onClick={() =>
                        setForm({
                          ...form,
                          provider: entry.key,
                          credentials: {},
                        })
                      }
                    >
                      <i className={`fa-brands ${entry.icon}`} />
                      {entry.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-xs text-base-content/60">
                  {providerMeta?.blurb}
                </p>
              </div>

              <div className="rounded-box border border-base-300 p-3">
                <p className="mb-2 flex items-center gap-2 text-sm font-medium">
                  <i className="fa-solid fa-key text-warning" />
                  Credentials
                  <span className="badge badge-ghost badge-xs gap-1">
                    <i className="fa-solid fa-lock" />
                    encrypted at rest
                  </span>
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {credentialFields.map((field) => (
                    <div key={field.key} className="form-control">
                      <label
                        htmlFor={`cred-${field.key}`}
                        className="label py-0 text-xs"
                      >
                        {field.label}
                      </label>
                      <input
                        id={`cred-${field.key}`}
                        type={field.secret ? "password" : "text"}
                        className="input input-sm w-full font-mono"
                        placeholder={
                          field.secret && editingId
                            ? "Leave blank to keep the stored value"
                            : field.placeholder || ""
                        }
                        value={form.credentials[field.key] ?? ""}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            credentials: {
                              ...form.credentials,
                              [field.key]: event.target.value,
                            },
                          })
                        }
                      />
                    </div>
                  ))}
                </div>

                {form.provider === "gdrive" && (
                  <div className="mt-3 space-y-2">
                    <p className="text-xs text-base-content/60">
                      Add this exact redirect URI to your OAuth client, then
                      authorise:
                    </p>
                    <code className="block overflow-x-auto rounded bg-base-200 p-2 text-xs">
                      {data.googleRedirectUri}
                    </code>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm gap-2"
                      disabled={busy || !editingId}
                      onClick={authorizeGoogle}
                    >
                      <i className="fa-brands fa-google" />
                      Authorise with Google
                    </button>
                    {!editingId && (
                      <p className="text-xs text-warning">
                        Save the destination first — the authorisation is tied
                        to it.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="form-control">
                <div className="mb-1 flex items-center justify-between">
                  <span className="label font-medium">Where it lands</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs gap-1"
                    onClick={() => tokensModal.current?.showModal()}
                  >
                    <i className="fa-solid fa-circle-question" />
                    Variables
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    className="input input-sm w-full font-mono"
                    aria-label="Folder path template"
                    placeholder="wa-scheduler/{{YYYY}}/{{MM}}"
                    value={form.pathTemplate}
                    onChange={(event) =>
                      setForm({ ...form, pathTemplate: event.target.value })
                    }
                  />
                  <input
                    className="input input-sm w-full font-mono"
                    aria-label="File name template"
                    placeholder="backup-{{datetime}}.tar.gz"
                    value={form.nameTemplate}
                    onChange={(event) =>
                      setForm({ ...form, nameTemplate: event.target.value })
                    }
                  />
                </div>
                <p className="mt-1.5 text-xs text-base-content/60">
                  A run right now would write{" "}
                  <code className="rounded bg-base-200 px-1">{preview}</code>
                </p>
              </div>

              <div className="form-control">
                <span className="label font-medium">What goes in</span>
                <div className="flex flex-wrap gap-4">
                  {[
                    {
                      key: "database",
                      label: "Database",
                      hint: "every collection",
                    },
                    {
                      key: "gallery",
                      label: "Gallery",
                      hint: "saved media",
                    },
                    {
                      key: "uploads",
                      label: "Uploads",
                      hint: "transient, deleted on send",
                    },
                  ].map((entry) => (
                    <label
                      key={entry.key}
                      className="flex cursor-pointer items-center gap-2"
                    >
                      <input
                        type="checkbox"
                        className="checkbox checkbox-sm checkbox-primary"
                        checked={form.contents[entry.key]}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            contents: {
                              ...form.contents,
                              [entry.key]: event.target.checked,
                            },
                          })
                        }
                      />
                      <span className="text-sm">
                        {entry.label}
                        <span className="ms-1 text-xs text-base-content/50">
                          ({entry.hint})
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="form-control">
                <label className="label cursor-pointer justify-start gap-2 font-medium">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm checkbox-primary"
                    checked={form.schedule.enabled}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        schedule: {
                          ...form.schedule,
                          enabled: event.target.checked,
                        },
                      })
                    }
                  />
                  Run on a schedule
                </label>

                {form.schedule.enabled && (
                  <div className="mt-2 space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {CRON_PRESETS.map((preset) => (
                        <button
                          key={preset.cron}
                          type="button"
                          className={`btn btn-xs ${form.schedule.cron === preset.cron ? "btn-primary" : "btn-outline"}`}
                          onClick={() =>
                            setForm({
                              ...form,
                              schedule: {
                                ...form.schedule,
                                cron: preset.cron,
                              },
                            })
                          }
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <input
                        className="input input-sm w-full font-mono"
                        aria-label="Cron expression"
                        value={form.schedule.cron}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            schedule: {
                              ...form.schedule,
                              cron: event.target.value,
                            },
                          })
                        }
                      />
                      <input
                        className="input input-sm w-full"
                        aria-label="Timezone"
                        placeholder="UTC"
                        value={form.schedule.timezone}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            schedule: {
                              ...form.schedule,
                              timezone: event.target.value,
                            },
                          })
                        }
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="form-control">
                <label
                  htmlFor="backup-retention"
                  className="label font-medium py-0"
                >
                  Delete copies older than
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="backup-retention"
                    type="number"
                    min="0"
                    className="input input-sm w-24"
                    value={form.retentionDays}
                    onChange={(event) =>
                      setForm({ ...form, retentionDays: event.target.value })
                    }
                  />
                  <span className="text-sm text-base-content/60">
                    days — 0 keeps everything. Only copies this app uploaded are
                    ever deleted.
                  </span>
                </div>
              </div>

              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => formModal.current?.close()}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy}
                >
                  {busy && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  {editingId ? "Save changes" : "Create destination"}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop modalRef={formModal} label="Close backup form" />
        </dialog>

        <dialog
          ref={tokensModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <h3 className="mb-1 text-lg font-bold">Path variables</h3>
            <p className="mb-4 text-sm text-base-content/60">
              Write these as <code>{"{{token}}"}</code> anywhere in the folder
              path or file name. An unknown token is left as written rather than
              blanked, so a typo is visible instead of silently colliding with
              the previous run.
            </p>
            <div className="overflow-x-auto rounded-box border border-base-300">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th>Token</th>
                    <th>Means</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tokens.map((token) => (
                    <tr key={token.token}>
                      <td className="font-mono">{`{{${token.token}}}`}</td>
                      <td className="text-sm">{token.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-action">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => tokensModal.current?.close()}
              >
                Close
              </button>
            </div>
          </div>
          <ModalBackdrop modalRef={tokensModal} label="Close variable list" />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
