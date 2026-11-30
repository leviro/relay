import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import ScrollTabs from "../components/ScrollTabs.jsx";
import { useToast } from "../components/Toast.jsx";
import { api, apiJson } from "../lib/api.js";
import { formatBytes, formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { previewDestination } from "../lib/pathTemplate.js";
import socket from "../lib/socket.js";

// Provider names are product names and stay in Latin script; only the blurb
// under each one is translated.
const PROVIDERS = [
  { key: "s3", label: "Amazon S3", icon: "fa-aws", brand: true },
  { key: "r2", label: "Cloudflare R2", icon: "fa-cloudflare", brand: true },
  {
    key: "gdrive",
    label: "Google Drive",
    icon: "fa-google-drive",
    brand: true,
  },
];

/** Per-provider credential form. `secret` fields are never sent back to us. */
const CREDENTIAL_FORM = {
  s3: [
    { key: "accessKeyId", labelKey: "backups.accessKeyId", secret: true },
    {
      key: "secretAccessKey",
      labelKey: "backups.secretAccessKey",
      secret: true,
    },
    { key: "bucket", labelKey: "backups.bucket", required: true },
    {
      key: "region",
      labelKey: "backups.region",
      placeholder: "eu-central-1",
    },
    {
      key: "endpoint",
      labelKey: "backups.endpointOptional",
      placeholder: "https://s3.eu-central-1.amazonaws.com",
    },
  ],
  r2: [
    { key: "accessKeyId", labelKey: "backups.accessKeyId", secret: true },
    {
      key: "secretAccessKey",
      labelKey: "backups.secretAccessKey",
      secret: true,
    },
    { key: "bucket", labelKey: "backups.bucket", required: true },
    { key: "region", labelKey: "backups.region", placeholder: "auto" },
    {
      key: "endpoint",
      labelKey: "backups.endpoint",
      required: true,
      placeholder: "https://<account>.r2.cloudflarestorage.com",
    },
  ],
  gdrive: [
    { key: "clientId", labelKey: "backups.oauthClientId" },
    {
      key: "clientSecret",
      labelKey: "backups.oauthClientSecret",
      secret: true,
    },
    {
      key: "folderId",
      labelKey: "backups.parentFolderId",
      placeholderKey: "backups.parentFolderPlaceholder",
    },
  ],
};

// The cron expressions themselves are syntax, not copy; only the human label
// beside each preset is translated.
const CRON_PRESETS = [
  { labelKey: "backups.cronHourly", cron: "0 * * * *" },
  { labelKey: "backups.cronDaily3", cron: "0 3 * * *" },
  { labelKey: "backups.cronDailyMidnight", cron: "0 0 * * *" },
  { labelKey: "backups.cronWeekly", cron: "0 3 * * 0" },
  { labelKey: "backups.cronMonthly", cron: "0 3 1 * *" },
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
  pathTemplate: "leviro-relay/{{YYYY}}/{{MM}}",
  nameTemplate: "backup-{{datetime}}.tar.gz",
  contents: { database: true, gallery: true, uploads: false },
  schedule: { enabled: true, cron: "0 3 * * *", timezone: "UTC" },
  retentionDays: 30,
  credentials: {},
};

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
  const { t } = useTranslation();
  const formModal = useRef(null);
  const tokensModal = useRef(null);
  const runDetailsModal = useRef(null);
  const [runDetails, setRunDetails] = useState(null);
  const { confirm } = useAppDialog();
  const { notify } = useToast();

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
  // The connection test's own result, kept out of `error` so a failed check
  // reads as an answer inside the form rather than as a page-level failure.
  const [testState, setTestState] = useState(null);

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
      if (event?.status === "success")
        notify(t("backups.completed"), "success");
      if (event?.status === "failed") {
        notify(t("backups.failedWithError", { error: event.error }), "error");
      }
      load();
    };
    socket.on("backup:progress", onProgress);
    return () => socket.off("backup:progress", onProgress);
  }, [load, notify, t]);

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
    setTestState(null);
    formModal.current?.showModal();
  }

  function openEdit(destination) {
    // Secrets are never sent to the browser, so the form starts blank and
    // the server treats a blank field as "keep what is stored".
    const credentials = Object.fromEntries(
      CREDENTIAL_FORM[destination.provider]
        .filter((field) => !field.secret)
        .map((field) => [
          field.key,
          destination.credentialHints?.[field.key] ?? "",
        ]),
    );
    // The private-endpoint opt-in is not a secret, so it comes back in full
    // in the hints — as the string the credential map stores it as. A
    // destination saved before this toggle existed has no hint and stays off.
    if (destination.provider === "s3" || destination.provider === "r2") {
      credentials.allowPrivateEndpoint =
        destination.credentialHints?.allowPrivateEndpoint === "true";
    }
    setForm({
      name: destination.name,
      provider: destination.provider,
      enabled: destination.enabled,
      pathTemplate: destination.pathTemplate,
      nameTemplate: destination.nameTemplate,
      contents: { ...destination.contents },
      schedule: { ...destination.schedule },
      retentionDays: destination.retentionDays,
      credentials,
    });
    setEditingId(destination.id);
    setError(null);
    setTestState(null);
    formModal.current?.showModal();
  }

  async function mutate(path, options, successMessage) {
    setBusy(true);
    try {
      const response = await api(path, options);
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      // Localized copy first: `result.message` is English, and for these
      // mutations it says nothing the caller did not already know.
      if (successMessage) notify(successMessage || result.message, "success");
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

  /**
   * Check the credentials in the form against the provider, without saving.
   *
   * Deliberately not routed through `mutate`: that reloads the destination
   * list and raises a page-level error, neither of which belongs to a check
   * that wrote nothing. A failure here is an answer, not a fault.
   *
   * `editingId` goes along so the server can fall back to the stored secrets
   * for any field left blank — the form is never given them, so testing an
   * edited bucket would otherwise have no access key to send.
   */
  async function testConnection() {
    setTestState({ status: "testing" });
    try {
      const response = await api("/backups/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: form.provider,
          credentials: form.credentials,
          id: editingId || undefined,
        }),
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setTestState({
        status: "ok",
        // The provider's own words — "Bucket reachable", the folder name Drive
        // resolved — say more than a generic tick.
        message: result.data?.detail || result.message,
      });
    } catch (err) {
      setTestState({ status: "error", message: err.message });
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
      editingId ? t("backups.updated") : t("backups.created"),
    );
    if (result) formModal.current?.close();
  }

  async function remove(destination) {
    const accepted = await confirm({
      title: t("backups.deleteTitle", { name: destination.name }),
      message: t("backups.deleteBody"),
      confirmLabel: t("backups.deleteConfirm"),
      tone: "danger",
    });
    if (!accepted) return;
    await mutate(
      `/backups/${destination.id}`,
      { method: "DELETE" },
      t("backups.removed"),
    );
  }

  /**
   * Save the OAuth client, then hand the operator to Google's consent screen
   * in a new tab. The callback stores the refresh token server-side, so this
   * page just reloads when they come back.
   */
  async function authorizeGoogle() {
    if (!editingId) {
      notify(t("backups.saveFirst"), "error");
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
      <div className="w-full py-2 sm:py-4">
        <header className="mb-6 flex flex-col justify-between gap-4 md:mb-8 md:flex-row md:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-shield-halved text-primary" />
              {t("nav.backups")}
            </h1>
            <p className="mt-1 text-base-content/60">{t("backups.subtitle")}</p>
          </div>
          <button
            type="button"
            className="btn btn-primary w-full gap-2 md:w-auto"
            onClick={openCreate}
          >
            <i className="fa-solid fa-plus" />
            {t("backups.newDestination")}
          </button>
        </header>

        {error && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label={t("common.dismissError")}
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
              <p className="font-medium">{t("backups.empty")}</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-base-content/60">
                {t("backups.emptyHint")}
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
                        {t(`backupStatus.${destination.lastStatus}`, {
                          defaultValue: destination.lastStatus,
                        })}
                      </span>
                      <input
                        type="checkbox"
                        className="toggle toggle-sm toggle-primary"
                        aria-label={
                          destination.enabled
                            ? t("backups.disableDestination", {
                                name: destination.name,
                              })
                            : t("backups.enableDestination", {
                                name: destination.name,
                              })
                        }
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
                              ? t("backups.disabled")
                              : t("backups.enabled"),
                          )
                        }
                      />
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                    <dt className="text-base-content/50">
                      {t("backups.contains")}
                    </dt>
                    <dd>
                      {[
                        destination.contents.database && t("backups.database"),
                        destination.contents.gallery && t("backups.gallery"),
                        destination.contents.uploads && t("backups.uploads"),
                      ]
                        .filter(Boolean)
                        .join(t("common.listSeparator")) ||
                        t("backups.nothingSelected")}
                    </dd>
                    <dt className="text-base-content/50">
                      {t("backups.schedule")}
                    </dt>
                    <dd className="font-mono" dir="ltr">
                      {destination.schedule.enabled
                        ? `${destination.schedule.cron} (${destination.schedule.timezone})`
                        : t("backups.manualOnly")}
                    </dd>
                    <dt className="text-base-content/50">
                      {t("backups.nextRun")}
                    </dt>
                    <dd>
                      {destination.nextRunAt
                        ? formatDateTime(destination.nextRunAt)
                        : "—"}
                    </dd>
                    <dt className="text-base-content/50">
                      {t("backups.lastRun")}
                    </dt>
                    <dd>
                      {destination.lastRunAt
                        ? `${formatDateTime(destination.lastRunAt)} · ${formatBytes(destination.lastSizeBytes)}`
                        : t("common.never")}
                    </dd>
                    <dt className="text-base-content/50">
                      {t("backups.keeps")}
                    </dt>
                    <dd>
                      {destination.retentionDays > 0
                        ? t("backups.dayCount", {
                            count: destination.retentionDays,
                          })
                        : t("backups.everything")}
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
                          t("backups.runStarted"),
                        )
                      }
                    >
                      <i className="fa-solid fa-cloud-arrow-up" />
                      {t("backups.backUpNow")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm gap-2"
                      disabled={busy}
                      onClick={() =>
                        mutate(
                          `/backups/${destination.id}/test`,
                          { method: "POST" },
                          t("backups.connectionOk"),
                        )
                      }
                    >
                      <i className="fa-solid fa-plug-circle-check" />
                      {t("backups.test")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm gap-2"
                      onClick={() => openEdit(destination)}
                    >
                      <i className="fa-solid fa-pen" />
                      {t("common.edit")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm gap-2 text-error"
                      onClick={() => remove(destination)}
                    >
                      <i className="fa-solid fa-trash" />
                      {t("common.delete")}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="card border border-base-300 bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title text-lg">{t("backups.recentRuns")}</h2>
            <p className="mb-2 text-xs text-base-content/60">
              {t("backups.recentRunsHint")}
            </p>
            <DataTable
              columns={[
                t("backups.started"),
                t("backups.destination"),
                t("common.status"),
                { label: t("gallery.size"), className: "hidden sm:table-cell" },
                {
                  label: t("backups.contents"),
                  className: "hidden md:table-cell",
                },
                { label: t("backups.took"), className: "hidden lg:table-cell" },
              ]}
              empty={data.runs.length === 0}
              emptyIcon="fa-clock-rotate-left"
              emptyText={t("backups.noRuns")}
              containerClassName="overflow-x-auto w-full"
              tableClassName="table table-zebra table-sm w-full"
            >
              {data.runs.map((run) => (
                <tr
                  key={run.id}
                  className={`hover ${CLICKABLE_ROW_CLASS}`}
                  {...rowClickProps(() => {
                    setRunDetails(run);
                    runDetailsModal.current?.showModal();
                  })}
                >
                  <td className="whitespace-nowrap text-sm">
                    {formatDateTime(run.startedAt)}
                    <span className="ms-1 badge badge-ghost badge-xs">
                      {t(`backupTrigger.${run.trigger}`, {
                        defaultValue: run.trigger,
                      })}
                    </span>
                  </td>
                  <td className="text-sm">{run.destinationName}</td>
                  <td>
                    <span
                      className={`badge badge-sm ${STATUS_BADGE[run.status]}`}
                    >
                      {t(`backupStatus.${run.status}`, {
                        defaultValue: run.status,
                      })}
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
                        title={t("backups.expiredHint")}
                      >
                        {t("backups.expired")}
                      </span>
                    )}
                  </td>
                  <td className="hidden md:table-cell text-xs text-base-content/60">
                    {run.status === "success"
                      ? t("backups.runContents", {
                          docs: formatCount(run.documentCount ?? 0),
                          files: formatCount(run.fileCount ?? 0),
                        })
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
                {editingId
                  ? t("backups.editDestination")
                  : t("backups.newDestinationTitle")}
              </h3>

              <div className="form-control">
                <label htmlFor="backup-name" className="label font-medium">
                  {t("common.name")} <span className="text-error">*</span>
                </label>
                <input
                  autoComplete="off"
                  id="backup-name"
                  className="input w-full"
                  placeholder={t("backups.namePlaceholder")}
                  value={form.name}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                  required
                />
              </div>

              <div className="form-control">
                <span className="label font-medium">
                  {t("backups.provider")}
                </span>
                <ScrollTabs
                  ariaLabel={t("backups.provider")}
                  value={form.provider}
                  onChange={(provider) => {
                    setTestState(null);
                    setForm({ ...form, provider, credentials: {} });
                  }}
                  items={PROVIDERS.map((entry) => ({
                    value: entry.key,
                    label: entry.label,
                    icon: entry.icon,
                    brand: true,
                  }))}
                />
                <p className="mt-1 text-xs text-base-content/60">
                  {providerMeta && t(`backups.blurb.${providerMeta.key}`)}
                </p>
              </div>

              <div className="rounded-box border border-base-300 p-3">
                <p className="mb-2 flex items-center gap-2 text-sm font-medium">
                  <i className="fa-solid fa-key text-warning" />
                  {t("backups.credentials")}
                  <span className="badge badge-ghost badge-xs gap-1">
                    <i className="fa-solid fa-lock" />
                    {t("backups.encryptedAtRest")}
                  </span>
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {credentialFields.map((field) => (
                    <div key={field.key} className="form-control">
                      <label
                        htmlFor={`cred-${field.key}`}
                        className="label py-0 text-xs"
                      >
                        {t(field.labelKey)}
                      </label>
                      <input
                        autoComplete="off"
                        id={`cred-${field.key}`}
                        type={field.secret ? "password" : "text"}
                        className="input input-sm w-full font-mono"
                        placeholder={
                          field.secret && editingId
                            ? t("backups.keepStored")
                            : field.placeholderKey
                              ? t(field.placeholderKey)
                              : field.placeholder || ""
                        }
                        value={form.credentials[field.key] ?? ""}
                        onChange={(event) => {
                          // A previous verdict describes credentials that no
                          // longer exist, and a stale green tick is worse than
                          // no tick at all.
                          setTestState(null);
                          setForm({
                            ...form,
                            credentials: {
                              ...form.credentials,
                              [field.key]: event.target.value,
                            },
                          });
                        }}
                      />
                    </div>
                  ))}
                </div>

                {/* A private endpoint is an explicit opt-in, per
                    destination — not a text field the operator could
                    mistype, and not something a Drive destination needs. */}
                {(form.provider === "s3" || form.provider === "r2") && (
                  <label className="mt-3 flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm checkbox-primary mt-0.5"
                      checked={form.credentials.allowPrivateEndpoint === true}
                      onChange={(event) => {
                        // The connection test's verdict depends on this:
                        // a private endpoint passes with it and fails
                        // without it.
                        setTestState(null);
                        setForm({
                          ...form,
                          credentials: {
                            ...form.credentials,
                            allowPrivateEndpoint: event.target.checked,
                          },
                        });
                      }}
                    />
                    <span className="text-sm">
                      {t("backups.allowPrivateEndpoint")}
                      <span className="block text-xs text-base-content/50">
                        {t("backups.allowPrivateEndpointHint")}
                      </span>
                    </span>
                  </label>
                )}

                {form.provider === "gdrive" && (
                  <div className="mt-3 space-y-2">
                    <p className="text-xs text-base-content/60">
                      {t("backups.redirectUriHint")}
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
                      {t("backups.authoriseGoogle")}
                    </button>
                    {!editingId && (
                      <p className="text-xs text-warning">
                        {t("backups.saveFirstHint")}
                      </p>
                    )}
                  </div>
                )}

                {/* Before saving, not after: a wrong key or a mistyped
                    endpoint is otherwise only discovered by a scheduled run,
                    hours later and with nobody watching. */}
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-base-300 pt-3">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm gap-2"
                    disabled={testState?.status === "testing"}
                    onClick={testConnection}
                  >
                    {testState?.status === "testing" ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <i className="fa-solid fa-plug-circle-check" />
                    )}
                    {t("backups.testConnection")}
                  </button>

                  {testState?.status === "ok" && (
                    <span className="flex min-w-0 items-center gap-1.5 text-xs text-success">
                      <i className="fa-solid fa-circle-check shrink-0" />
                      <span className="truncate">
                        {testState.message || t("backups.testPassed")}
                      </span>
                    </span>
                  )}
                  {testState?.status === "error" && (
                    <span className="flex min-w-0 items-center gap-1.5 text-xs text-error">
                      <i className="fa-solid fa-circle-xmark shrink-0" />
                      <span className="line-clamp-2">{testState.message}</span>
                    </span>
                  )}
                  {!testState && (
                    <span className="text-xs text-base-content/50">
                      {t("backups.testHint")}
                    </span>
                  )}
                </div>
              </div>

              <div className="form-control">
                <div className="mb-1 flex items-center justify-between">
                  <span className="label font-medium">
                    {t("backups.whereItLands")}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs gap-1"
                    onClick={() => tokensModal.current?.showModal()}
                  >
                    <i className="fa-solid fa-circle-question" />
                    {t("backups.variables")}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    autoComplete="off"
                    className="input input-sm w-full font-mono"
                    aria-label={t("backups.folderTemplate")}
                    placeholder="leviro-relay/{{YYYY}}/{{MM}}"
                    value={form.pathTemplate}
                    onChange={(event) =>
                      setForm({ ...form, pathTemplate: event.target.value })
                    }
                  />
                  <input
                    autoComplete="off"
                    className="input input-sm w-full font-mono"
                    aria-label={t("backups.nameTemplate")}
                    placeholder="backup-{{datetime}}.tar.gz"
                    value={form.nameTemplate}
                    onChange={(event) =>
                      setForm({ ...form, nameTemplate: event.target.value })
                    }
                  />
                </div>
                <p className="mt-1.5 text-xs text-base-content/60">
                  {t("backups.previewLead")}{" "}
                  <code className="rounded bg-base-200 px-1" dir="ltr">
                    {preview}
                  </code>
                </p>
              </div>

              <div className="form-control">
                <span className="label font-medium">
                  {t("backups.whatGoesIn")}
                </span>
                <div className="flex flex-wrap gap-4">
                  {[
                    {
                      key: "database",
                      labelKey: "backups.databaseLabel",
                      hintKey: "backups.databaseHint",
                    },
                    {
                      key: "gallery",
                      labelKey: "backups.galleryLabel",
                      hintKey: "backups.galleryHint",
                    },
                    {
                      key: "uploads",
                      labelKey: "backups.uploadsLabel",
                      hintKey: "backups.uploadsHint",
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
                        {t(entry.labelKey)}
                        <span className="ms-1 text-xs text-base-content/50">
                          ({t(entry.hintKey)})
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
                  {t("backups.runOnSchedule")}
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
                          {t(preset.labelKey)}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <input
                        autoComplete="off"
                        className="input input-sm w-full font-mono"
                        aria-label={t("backups.cronExpression")}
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
                        autoComplete="off"
                        className="input input-sm w-full"
                        aria-label={t("backups.timezone")}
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
                  {t("backups.deleteOlderThan")}
                </label>
                {/* Hint under the field, not beside it. Squeezed into the
                    column next to a 6rem input it wrapped to three lines and
                    read as a caption for something else. */}
                <input
                  autoComplete="off"
                  id="backup-retention"
                  type="number"
                  min="0"
                  className="input input-sm w-24"
                  value={form.retentionDays}
                  onChange={(event) =>
                    setForm({ ...form, retentionDays: event.target.value })
                  }
                />
                <p className="mt-1 text-sm text-base-content/60">
                  {t("backups.retentionHint")}
                </p>
              </div>

              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => formModal.current?.close()}
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy}
                >
                  {busy && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  {editingId
                    ? t("common.saveChanges")
                    : t("backups.createDestination")}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop modalRef={formModal} label={t("backups.closeForm")} />
        </dialog>

        <dialog
          ref={tokensModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <h3 className="mb-1 text-lg font-bold">
              {t("backups.pathVariables")}
            </h3>
            <p className="mb-4 text-sm text-base-content/60">
              {t("backups.pathVariablesHint")}
            </p>
            <div className="overflow-x-auto rounded-box border border-base-300">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th>{t("backups.token")}</th>
                    <th>{t("backups.means")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tokens.map((token) => (
                    <tr key={token.token}>
                      <td className="font-mono">{`{{${token.token}}}`}</td>
                      <td className="text-sm">
                        {t(`backupToken.${token.token}`, {
                          defaultValue: token.description,
                        })}
                      </td>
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
                {t("common.close")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={tokensModal}
            label={t("backups.closeVariables")}
          />
        </dialog>

        <DetailsDialog
          modalRef={runDetailsModal}
          title={t("backups.runDetailsTitle")}
          icon="fa-clock-rotate-left"
        >
          {runDetails && (
            <>
              <p className="flex items-center gap-2 text-sm font-medium">
                <span className="min-w-0 truncate">
                  {runDetails.destinationName}
                </span>
                <span
                  className={`badge badge-sm ms-auto ${STATUS_BADGE[runDetails.status] || "badge-ghost"}`}
                >
                  {t(`backupStatus.${runDetails.status}`, {
                    defaultValue: runDetails.status,
                  })}
                </span>
              </p>

              <div>
                <DetailRow
                  label={t("backups.storedAt")}
                  value={runDetails.location}
                />
                <DetailRow
                  label={t("backups.checksum")}
                  value={runDetails.checksum}
                />
              </div>

              <DetailText
                label={t("details.error")}
                value={runDetails.error}
                tone="text-error"
              />

              <DetailFacts
                items={[
                  {
                    label: t("backups.provider"),
                    value: PROVIDERS.find(
                      (entry) => entry.key === runDetails.provider,
                    )?.label,
                  },
                  {
                    label: t("backups.started"),
                    value: runDetails.startedAt ? (
                      <>
                        {formatDateTime(runDetails.startedAt)}
                        <span className="ms-1 badge badge-ghost badge-xs">
                          {t(`backupTrigger.${runDetails.trigger}`, {
                            defaultValue: runDetails.trigger,
                          })}
                        </span>
                      </>
                    ) : null,
                  },
                  {
                    label: t("backups.finished"),
                    value: runDetails.finishedAt
                      ? formatDateTime(runDetails.finishedAt)
                      : null,
                  },
                  {
                    label: t("backups.took"),
                    value: runDetails.durationMs
                      ? formatDuration(runDetails.durationMs)
                      : null,
                  },
                  {
                    label: t("gallery.size"),
                    value: runDetails.sizeBytes ? (
                      <>
                        {formatBytes(runDetails.sizeBytes)}
                        {runDetails.pruned && (
                          <span
                            className="ms-1 badge badge-ghost badge-xs"
                            title={t("backups.expiredHint")}
                          >
                            {t("backups.expired")}
                          </span>
                        )}
                      </>
                    ) : null,
                  },
                  {
                    label: t("backups.contents"),
                    value:
                      runDetails.status === "success"
                        ? t("backups.runContents", {
                            docs: formatCount(runDetails.documentCount ?? 0),
                            files: formatCount(runDetails.fileCount ?? 0),
                          })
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
