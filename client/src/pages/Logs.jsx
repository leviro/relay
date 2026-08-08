import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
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
import { api, apiJson } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";

const LEVELS = ["all", "trace", "debug", "info", "warn", "error", "fatal"];
const LEVEL_ICONS = {
  all: "fa-list",
  trace: "fa-bug",
  debug: "fa-magnifying-glass",
  info: "fa-circle-info",
  warn: "fa-triangle-exclamation",
  error: "fa-circle-xmark",
  fatal: "fa-skull-crossbones",
};
const LEVEL_BADGE = {
  trace: "badge-neutral",
  debug: "badge-secondary",
  info: "badge-info",
  warn: "badge-warning",
  error: "badge-error",
  fatal: "badge-error",
};
/** Icon tint per level, so a filter tab still reads as its severity when it
 *  is not the selected one (the selected tab takes the shared tab-active
 *  treatment, which is a solid primary fill). */
const LEVEL_TINT = {
  all: "",
  trace: "text-base-content/60",
  debug: "text-secondary",
  info: "text-info",
  warn: "text-warning",
  error: "text-error",
  fatal: "text-error",
};
const AUDIT_CATEGORIES = [
  "auth",
  "compose",
  "campaign",
  "template",
  "contacts",
  "settings",
  "queue",
  "worker",
  "system",
];

function auditResultBadgeClass(result) {
  return result === "success"
    ? "badge-success"
    : result === "warning"
      ? "badge-warning"
      : "badge-error";
}

function auditStatusClass(statusCode) {
  return statusCode >= 500
    ? "text-error"
    : statusCode >= 400
      ? "text-warning"
      : "text-success";
}

function SystemLogsTab() {
  const { t } = useTranslation();
  const { confirm } = useAppDialog();
  const [search, setSearch] = useSearchParams();
  const [data, setData] = useState({
    logs: [],
    logFiles: [],
    totalLogs: 0,
    currentFile: "app.log",
    currentLevel: "all",
    currentLimit: 100,
    currentPage: 1,
  });
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState(null);
  const detailsModal = useRef(null);
  const [details, setDetails] = useState(null);
  const query = search.toString();

  const load = useCallback(async () => {
    try {
      const response = await api(`/logs${query ? `?${query}` : ""}`);
      const result = await response.json();
      if (!result.success)
        throw new Error(result.error || t("logs.loadFailed"));
      setData(result.data);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, [query, t]);

  useEffect(() => {
    load();
  }, [load]);

  function update(values) {
    const next = new URLSearchParams();
    const merged = {
      file: data.currentFile,
      level: data.currentLevel,
      limit: String(data.currentLimit),
      page: String(data.currentPage),
      ...values,
    };
    Object.entries(merged).forEach(([key, value]) => {
      if (
        value &&
        !(key === "level" && value === "all") &&
        !(key === "page" && value === "1")
      )
        next.set(key, value);
    });
    setSearch(next);
  }

  async function remove(name) {
    const accepted = await confirm({
      title: t("logs.deleteTitle"),
      message: t("logs.deleteBody", { name }),
      confirmLabel: t("logs.deleteConfirm"),
      tone: "danger",
    });
    if (!accepted) return;
    try {
      const response = await api(`/logs/${encodeURIComponent(name)}`, {
        method: "DELETE",
      });
      const result = await response.json();
      if (!result.success)
        throw new Error(result.error || t("logs.deleteFailed"));
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function download(name) {
    setDownloading(name);
    try {
      const response = await api(`/logs/${encodeURIComponent(name)}/download`, {
        headers: { Accept: "application/octet-stream" },
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error || t("logs.downloadFailed"));
      }

      const blobUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 0);
      setError(null);
    } catch (downloadError) {
      setError(downloadError.message);
    } finally {
      setDownloading(null);
    }
  }

  const pages = Math.ceil(data.totalLogs / data.currentLimit);

  return (
    <>
      {error && (
        <div className="alert alert-error mb-6">
          <i className="fa-solid fa-circle-xmark" />
          <span>{error}</span>
        </div>
      )}

      <section className="card bg-base-100 shadow-xl mb-6 animate-fade-in-up">
        <div className="card-body">
          <h2 className="card-title text-lg mb-4">
            <i className="fa-solid fa-folder-open text-primary" />
            {t("logs.logFiles")}
          </h2>
          <DataTable
            columns={[
              t("gallery.file"),
              t("gallery.size"),
              {
                label: t("logs.lastModified"),
                className: "hidden sm:table-cell",
              },
              t("common.actions"),
            ]}
            empty={data.logFiles.length === 0}
            emptyIcon="fa-file-circle-xmark"
            emptyText={t("logs.noFiles")}
            tableClassName="table table-sm"
          >
            {data.logFiles.map((file) => (
              <tr
                key={file.name}
                className={`hover ${file.name === data.currentFile ? "bg-primary/10" : ""}`}
              >
                <td className="font-mono max-w-[140px] sm:max-w-[180px] truncate">
                  <button
                    type="button"
                    aria-current={
                      file.name === data.currentFile ? "true" : undefined
                    }
                    className={`link ${file.name === data.currentFile ? "link-primary font-semibold no-underline" : "link-hover"}`}
                    onClick={() => update({ file: file.name, page: "1" })}
                  >
                    <i
                      className={`fa-solid me-2 ${file.name === data.currentFile ? "fa-circle-dot text-primary" : "fa-file-lines"}`}
                    />
                    {file.name}
                  </button>
                </td>
                <td>{file.sizeFormatted}</td>
                <td className="hidden sm:table-cell text-sm text-base-content/70">
                  {file.modifiedAtFormatted}
                </td>
                <td className="flex gap-2">
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    title={t("gallery.download")}
                    aria-label={t("logs.downloadFile", { name: file.name })}
                    disabled={downloading === file.name}
                    onClick={() => download(file.name)}
                  >
                    <i
                      className={`fa-solid ${
                        downloading === file.name
                          ? "fa-spinner fa-spin"
                          : "fa-download"
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost text-error"
                    title={t("common.delete")}
                    onClick={() => remove(file.name)}
                  >
                    <i className="fa-solid fa-trash" />
                  </button>
                </td>
              </tr>
            ))}
          </DataTable>
        </div>
      </section>

      <div className="flex flex-col gap-3 mb-6">
        {/* Severity filter. Previously these were `btn`s whose "selected" class
            was a `badge-*` colour, which does nothing to a button — so every
            level except All and Fatal looked identical whether or not it was
            the active filter. They are a tab bar, so they render as one. */}
        <div
          role="tablist"
          aria-label={t("logs.filterByLevel")}
          className="tabs tabs-box w-full overflow-x-auto"
        >
          {LEVELS.map((level) => {
            const active = data.currentLevel === level;
            return (
              <button
                type="button"
                role="tab"
                key={level}
                aria-selected={active}
                className={`tab gap-2 shrink-0 ${active ? "tab-active" : ""}`}
                onClick={() => update({ level, page: "1" })}
              >
                <i
                  className={`fa-solid ${LEVEL_ICONS[level]} ${active ? "" : LEVEL_TINT[level]}`}
                />
                {level === "all" ? t("common.all") : t(`logLevel.${level}`)}
              </button>
            );
          })}
        </div>
        <div className="flex w-full flex-wrap justify-start items-center gap-2">
          <span className="text-sm text-base-content/60">
            {t("common.perPage")}
          </span>
          <div className="join">
            {[100, 250, 500].map((limit) => (
              <button
                type="button"
                key={limit}
                aria-pressed={data.currentLimit === limit}
                className={`join-item btn btn-xs ${data.currentLimit === limit ? "btn-primary" : ""}`}
                onClick={() => update({ limit: String(limit), page: "1" })}
              >
                {formatCount(limit)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mb-4 flex w-full flex-col items-start justify-center gap-1 text-sm text-base-content/70">
        <span>
          <i className="fa-solid fa-file-lines me-1" />
          {t("logs.viewing")} <strong>{data.currentFile}</strong>
        </span>
        <span>
          <i className="fa-solid fa-hashtag me-1" />
          {t("logs.totalEntries", { count: data.totalLogs })}
        </span>
      </div>

      <section className="card bg-base-100 shadow-xl animate-fade-in-up">
        <div className="card-body p-0 sm:p-6">
          <DataTable
            columns={[
              t("logs.time"),
              t("logs.level"),
              { label: t("logs.module"), className: "hidden md:table-cell" },
              t("common.message"),
            ]}
            empty={data.logs.length === 0}
            emptyIcon="fa-scroll"
            emptyText={
              data.currentLevel !== "all"
                ? t("logs.noLogsAtLevel", {
                    level: t(`logLevel.${data.currentLevel}`, {
                      defaultValue: data.currentLevel,
                    }),
                  })
                : t("logs.noLogs")
            }
            tableClassName="table table-zebra table-sm"
          >
            {data.logs.map((log) => (
              <tr
                key={`${log.time}-${log.level}-${log.module || "app"}-${log.msg || "log"}`}
                className={`hover ${CLICKABLE_ROW_CLASS}`}
                {...rowClickProps(() => {
                  setDetails(log);
                  detailsModal.current?.showModal();
                })}
              >
                <td className="text-xs font-mono whitespace-nowrap">
                  <i className="fa-regular fa-clock me-1 text-base-content/50" />
                  {formatDateTime(log.time)}
                </td>
                <td>
                  <span
                    className={`badge gap-1 flex items-center justify-center ${LEVEL_BADGE[log.levelLabel] || ""}`}
                  >
                    <i
                      className={`fa-solid ${LEVEL_ICONS[log.levelLabel] || "fa-circle-info"}`}
                    />
                    {t(`logLevel.${log.levelLabel}`, {
                      defaultValue: log.levelLabel,
                    })}
                  </span>
                </td>
                <td className="hidden md:table-cell font-medium text-sm">
                  {log.module ? (
                    <span className="badge badge-ghost badge-sm">
                      {log.module}
                    </span>
                  ) : (
                    <span className="text-base-content/40">-</span>
                  )}
                </td>
                <td className="max-w-[220px] sm:max-w-lg truncate">
                  {log.msg && (
                    <span className="text-sm">
                      {log.msg.substring(0, 150)}
                      {log.msg.length > 150 ? "..." : ""}
                    </span>
                  )}
                  {log.err && (
                    <div className="text-xs text-error mt-1">
                      <strong>{log.err.type}:</strong> {log.err.message}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
          {pages > 1 && (
            <div className="flex justify-center mt-6 pb-4 sm:pb-0">
              <div className="join">
                {data.currentPage > 1 && (
                  <button
                    type="button"
                    className="join-item btn"
                    onClick={() =>
                      update({ page: String(data.currentPage - 1) })
                    }
                  >
                    <i className="fa-solid fa-chevron-left" />
                  </button>
                )}
                <button type="button" className="join-item btn btn-disabled">
                  {t("common.page", {
                    page: formatCount(data.currentPage),
                    pages: formatCount(pages),
                  })}
                </button>
                {data.currentPage < pages && (
                  <button
                    type="button"
                    className="join-item btn"
                    onClick={() =>
                      update({ page: String(data.currentPage + 1) })
                    }
                  >
                    <i className="fa-solid fa-chevron-right" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      <DetailsDialog
        modalRef={detailsModal}
        title={t("logs.logDetailsTitle")}
        icon="fa-scroll"
      >
        {details && (
          <>
            <p className="flex items-center gap-2 text-sm font-medium">
              <span
                className={`badge gap-1 ${LEVEL_BADGE[details.levelLabel] || ""}`}
              >
                <i
                  className={`fa-solid ${LEVEL_ICONS[details.levelLabel] || "fa-circle-info"}`}
                />
                {t(`logLevel.${details.levelLabel}`, {
                  defaultValue: details.levelLabel,
                })}
              </span>
              {details.module && (
                <span className="badge badge-ghost badge-sm">
                  {details.module}
                </span>
              )}
              <span className="ms-auto text-xs font-normal opacity-60">
                {formatDateTime(details.time)}
              </span>
            </p>

            <DetailText label={t("common.message")} value={details.msg} />
            {details.err && (
              <DetailText
                label={t("details.error")}
                value={[
                  [details.err.type, details.err.message]
                    .filter(Boolean)
                    .join(": "),
                  details.err.stack,
                ]
                  .filter(Boolean)
                  .join("\n\n")}
                tone="text-error"
              />
            )}
          </>
        )}
      </DetailsDialog>
    </>
  );
}

function AuditLogTab() {
  const { t } = useTranslation();
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [filters, setFilters] = useState({
    q: "",
    category: "",
    result: "",
    user: "",
  });
  const [form, setForm] = useState({
    q: "",
    category: "",
    result: "",
    user: "",
  });
  const [error, setError] = useState(null);
  const detailsModal = useRef(null);
  const [details, setDetails] = useState(null);

  const load = useCallback(
    async (page, appliedFilters) => {
      try {
        const params = new URLSearchParams({
          ...appliedFilters,
          page,
        }).toString();
        const data = await apiJson(`/audit?${params}`);
        setLogs(data.logs || []);
        setTotal(data.total || 0);
        setPages(data.pages || 1);
        setCurrentPage(data.currentPage || 1);
        setFilters(data.filters || appliedFilters);
      } catch (err) {
        setError(err.message || t("logs.auditLoadFailed"));
      }
    },
    [t],
  );

  useEffect(() => {
    load(1, { q: "", category: "", result: "", user: "" });
  }, [load]);

  function submitFilters(event) {
    event.preventDefault();
    load(1, form);
  }

  function clearFilters() {
    const empty = { q: "", category: "", result: "", user: "" };
    setForm(empty);
    load(1, empty);
  }

  return (
    <>
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
        <p className="text-base-content/60 text-sm">
          {t("logs.auditIntro")} {t("logs.totalEntries", { count: total })}
        </p>
        <button
          type="button"
          className="btn btn-ghost btn-sm gap-1 shrink-0"
          onClick={() => load(currentPage, filters)}
        >
          <i className="fa-solid fa-arrows-rotate" /> {t("common.refresh")}
        </button>
      </div>

      {error && (
        <div className="alert alert-error mb-6">
          <span>{error}</span>
        </div>
      )}

      <form
        onSubmit={submitFilters}
        className="card bg-base-100 border border-base-200 shadow mb-6"
      >
        <div className="card-body p-4">
          <div className="flex flex-wrap gap-3 items-end">
            <div className="form-control flex-1 min-w-[160px]">
              <label htmlFor="search" className="label py-0">
                <span className=" text-xs">{t("common.search")}</span>
              </label>
              <input
                id="search"
                type="text"
                value={form.q}
                onChange={(event) =>
                  setForm({ ...form, q: event.target.value })
                }
                className="input input-sm "
                placeholder={t("logs.searchPlaceholder")}
              />
            </div>
            <div className="form-control">
              <label htmlFor="category" className="label py-0">
                <span className=" text-xs">{t("logs.category")}</span>
              </label>
              <select
                id="category"
                value={form.category}
                onChange={(event) =>
                  setForm({ ...form, category: event.target.value })
                }
                className="select select-sm "
              >
                <option value="">{t("common.all")}</option>
                {AUDIT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(`auditCategory.${c}`, { defaultValue: c })}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-control">
              <label htmlFor="result" className="label py-0">
                <span className=" text-xs">{t("logs.result")}</span>
              </label>
              <select
                id="result"
                value={form.result}
                onChange={(event) =>
                  setForm({ ...form, result: event.target.value })
                }
                className="select select-sm "
              >
                <option value="">{t("common.all")}</option>
                <option value="success">✅ {t("auditResult.success")}</option>
                <option value="warning">⚠️ {t("auditResult.warning")}</option>
                <option value="failure">❌ {t("auditResult.failure")}</option>
              </select>
            </div>
            <div className="form-control">
              <label htmlFor="user" className="label py-0">
                <span className=" text-xs">{t("logs.user")}</span>
              </label>
              <input
                id="user"
                type="text"
                value={form.user}
                onChange={(event) =>
                  setForm({ ...form, user: event.target.value })
                }
                className="input input-sm  w-28"
                placeholder={t("login.username")}
              />
            </div>
            <button
              type="submit"
              className="btn btn-sm btn-primary gap-1 self-end"
            >
              <i className="fa-solid fa-filter" /> {t("common.filter")}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost self-end"
              onClick={clearFilters}
            >
              {t("common.clear")}
            </button>
          </div>
        </div>
      </form>

      <div className="card bg-base-100 border border-base-200 shadow">
        <div className="card-body p-0">
          <DataTable
            columns={[
              t("logs.time"),
              t("logs.user"),
              t("logs.action"),
              { label: t("logs.category"), className: "hidden sm:table-cell" },
              t("logs.result"),
              { label: t("logs.method"), className: "hidden md:table-cell" },
              { label: "URL", className: "hidden lg:table-cell" },
              { label: t("common.status"), className: "hidden md:table-cell" },
              { label: "IP", className: "hidden lg:table-cell" },
              { label: t("logs.duration"), className: "hidden lg:table-cell" },
            ]}
            empty={logs.length === 0}
            emptyIcon="fa-clipboard-list"
            emptyText={t("logs.noAuditLogs")}
            tableClassName="table table-sm table-zebra"
          >
            {logs.map((log) => (
              <tr
                key={log.id}
                className={`hover ${CLICKABLE_ROW_CLASS}`}
                {...rowClickProps(() => {
                  setDetails(log);
                  detailsModal.current?.showModal();
                })}
              >
                <td className="text-xs whitespace-nowrap text-base-content/60">
                  {formatDateTime(log.timestamp)}
                </td>
                <td>
                  <div className="flex items-center gap-1">
                    <div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center text-primary text-xs">
                      <i className="fa-solid fa-user" style={{ fontSize: 8 }} />
                    </div>
                    <span className="text-xs font-mono">
                      {log.user || t("logs.anonymous")}
                    </span>
                  </div>
                </td>
                {/* The payload and error moved to the row's details dialog —
                    an inline disclosure could not show them on the small
                    screens that hide most of these columns anyway. */}
                <td className="font-mono text-xs text-primary">{log.action}</td>
                <td className="hidden sm:table-cell">
                  <span className="badge badge-xs badge-ghost">
                    {t(`auditCategory.${log.category}`, {
                      defaultValue: log.category,
                    })}
                  </span>
                </td>
                <td>
                  <span
                    className={`badge badge-xs ${auditResultBadgeClass(log.result)}`}
                  >
                    {t(`auditResult.${log.result}`, {
                      defaultValue: log.result,
                    })}
                  </span>
                </td>
                <td className="hidden md:table-cell">
                  <code className="text-xs">{log.method || ""}</code>
                </td>
                <td
                  className="hidden lg:table-cell text-xs text-base-content/60 max-w-[200px] truncate"
                  title={log.url}
                >
                  {log.url || ""}
                </td>
                <td className="hidden md:table-cell">
                  <code
                    className={`text-xs ${auditStatusClass(log.statusCode)}`}
                  >
                    {log.statusCode || ""}
                  </code>
                </td>
                <td className="hidden lg:table-cell text-xs text-base-content/50 font-mono">
                  {log.ip || ""}
                </td>
                <td className="hidden lg:table-cell text-xs text-base-content/50">
                  {log.duration
                    ? t("logs.milliseconds", {
                        value: formatCount(log.duration),
                      })
                    : ""}
                </td>
              </tr>
            ))}
          </DataTable>

          {pages > 1 && (
            <div className="flex justify-center gap-2 p-4 border-t border-base-200 flex-wrap">
              {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
                <button
                  type="button"
                  key={p}
                  className={`btn btn-xs ${currentPage === p ? "btn-primary" : "btn-ghost"}`}
                  onClick={() => load(p, filters)}
                >
                  {formatCount(p)}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <DetailsDialog
        modalRef={detailsModal}
        title={t("logs.auditDetailsTitle")}
        icon="fa-clipboard-list"
      >
        {details && (
          <>
            <p className="flex items-center gap-2 text-sm font-medium">
              <i className="fa-solid fa-user text-primary" />
              <span className="min-w-0 truncate font-mono">
                {details.user || t("logs.anonymous")}
              </span>
              <span
                className={`badge badge-sm ms-auto ${auditResultBadgeClass(details.result)}`}
              >
                {t(`auditResult.${details.result}`, {
                  defaultValue: details.result,
                })}
              </span>
            </p>

            <div>
              <DetailRow label={t("logs.action")} value={details.action} />
              <DetailRow
                label="URL"
                value={
                  details.url
                    ? `${details.method ? `${details.method} ` : ""}${details.url}`
                    : null
                }
              />
              <DetailRow label="IP" value={details.ip} />
            </div>

            <DetailText
              label={t("details.error")}
              value={details.errorMsg}
              tone="text-error"
            />
            <DetailText
              label={t("details.title")}
              value={
                details.details && Object.keys(details.details).length > 0
                  ? JSON.stringify(details.details, null, 2)
                  : null
              }
            />

            <DetailFacts
              items={[
                {
                  label: t("logs.time"),
                  value: details.timestamp
                    ? formatDateTime(details.timestamp)
                    : null,
                },
                {
                  label: t("logs.category"),
                  value: details.category
                    ? t(`auditCategory.${details.category}`, {
                        defaultValue: details.category,
                      })
                    : null,
                },
                {
                  label: t("common.status"),
                  value: details.statusCode ? (
                    <code
                      className={`text-xs ${auditStatusClass(details.statusCode)}`}
                    >
                      {details.statusCode}
                    </code>
                  ) : null,
                },
                {
                  label: t("logs.duration"),
                  value: details.duration
                    ? t("logs.milliseconds", {
                        value: formatCount(details.duration),
                      })
                    : null,
                },
              ]}
            />
          </>
        )}
      </DetailsDialog>
    </>
  );
}

export default function Logs() {
  const { t } = useTranslation();
  const [tab, setTab] = useState("system");

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-scroll text-primary" />
              {t("nav.logs")}
            </h1>
            <p className="text-base-content/60 mt-1">{t("logs.subtitle")}</p>
          </div>
          <div role="tablist" className="tabs tabs-box w-full sm:w-fit">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "system"}
              className={`tab gap-2 ${tab === "system" ? "tab-active" : ""}`}
              onClick={() => setTab("system")}
            >
              <i className="fa-solid fa-server" /> {t("logs.system")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "audit"}
              className={`tab gap-2 ${tab === "audit" ? "tab-active" : ""}`}
              onClick={() => setTab("audit")}
            >
              <i className="fa-solid fa-clipboard-list" /> {t("logs.audit")}
            </button>
          </div>
        </div>

        {tab === "system" ? <SystemLogsTab /> : <AuditLogTab />}
      </div>
    </DashboardLayout>
  );
}
