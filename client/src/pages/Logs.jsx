import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import DashboardLayout from "../components/DashboardLayout.jsx";
import { api, apiJson } from "../lib/api.js";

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
  const query = search.toString();

  const load = useCallback(async () => {
    try {
      const response = await api(`/logs${query ? `?${query}` : ""}`);
      const result = await response.json();
      if (!result.success)
        throw new Error(result.error || "Failed to load logs");
      setData(result.data);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, [query]);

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
    if (!window.confirm(`Delete log file "${name}"?`)) return;
    try {
      const response = await api(`/logs/${encodeURIComponent(name)}`, {
        method: "DELETE",
      });
      const result = await response.json();
      if (!result.success)
        throw new Error(result.error || "Failed to delete file");
      await load();
    } catch (err) {
      setError(err.message);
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
            Log Files
          </h2>
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Size</th>
                  <th className="hidden sm:table-cell">Last Modified</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.logFiles.length ? (
                  data.logFiles.map((file) => (
                    <tr
                      key={file.name}
                      className={`hover ${file.name === data.currentFile ? "bg-primary/10" : ""}`}
                    >
                      <td className="font-mono max-w-[140px] sm:max-w-[180px] truncate">
                        <button
                          type="button"
                          className="link link-primary"
                          onClick={() => update({ file: file.name, page: "1" })}
                        >
                          <i className="fa-solid fa-file-lines mr-2" />
                          {file.name}
                        </button>
                      </td>
                      <td>{file.sizeFormatted}</td>
                      <td className="hidden sm:table-cell text-sm text-base-content/70">
                        {file.modifiedAtFormatted}
                      </td>
                      <td className="flex gap-2">
                        <a
                          href={`/api/logs/${encodeURIComponent(file.name)}/download`}
                          className="btn btn-xs btn-ghost"
                          title="Download"
                        >
                          <i className="fa-solid fa-download" />
                        </a>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost text-error"
                          title="Delete"
                          onClick={() => remove(file.name)}
                        >
                          <i className="fa-solid fa-trash" />
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan="4"
                      className="text-center text-base-content/60"
                    >
                      No log files found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-2 mb-6">
        <div className="flex w-full overflow-x-auto py-1 justify-start items-center gap-2">
          {LEVELS.map((level) => (
            <button
              type="button"
              key={level}
              className={`btn btn-sm gap-2 shrink-0 ${data.currentLevel === level ? (level === "all" ? "btn-primary" : level === "fatal" ? "btn-error btn-outline" : LEVEL_BADGE[level]) : "btn-ghost"}`}
              onClick={() => update({ level, page: "1" })}
            >
              <i className={`fa-solid ${LEVEL_ICONS[level]}`} />
              {level[0].toUpperCase() + level.slice(1)}
            </button>
          ))}
        </div>
        <div className="flex w-full flex-wrap justify-start items-center gap-2">
          <span className="text-sm text-base-content/60">Per page:</span>
          <div className="join">
            {[100, 250, 500].map((limit) => (
              <button
                type="button"
                key={limit}
                className={`join-item btn btn-xs ${data.currentLimit === limit ? "btn-active" : ""}`}
                onClick={() => update({ limit: String(limit), page: "1" })}
              >
                {limit}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mb-4 flex w-full flex-col items-start justify-center gap-1 text-sm text-base-content/70">
        <span>
          <i className="fa-solid fa-file-lines mr-1" />
          Viewing: <strong>{data.currentFile}</strong>
        </span>
        <span>
          <i className="fa-solid fa-hashtag mr-1" />
          Total: <strong>{data.totalLogs}</strong> entries
        </span>
      </div>

      <section className="card bg-base-100 shadow-xl animate-fade-in-up">
        <div className="card-body p-0 sm:p-6">
          {data.logs.length ? (
            <>
              <div className="overflow-x-auto">
                <table className="table table-zebra table-sm">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Level</th>
                      <th className="hidden md:table-cell">Module</th>
                      <th>Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.logs.map((log) => (
                      <tr
                        key={`${log.time}-${log.level}-${log.module || "app"}-${log.msg || "log"}`}
                        className="hover"
                      >
                        <td className="text-xs font-mono whitespace-nowrap">
                          <i className="fa-regular fa-clock mr-1 text-base-content/50" />
                          {new Date(log.time).toLocaleString()}
                        </td>
                        <td>
                          <span
                            className={`badge gap-1 flex items-center justify-center ${LEVEL_BADGE[log.levelLabel] || ""}`}
                          >
                            <i
                              className={`fa-solid ${LEVEL_ICONS[log.levelLabel] || "fa-circle-info"}`}
                            />
                            {log.levelLabel}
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
                  </tbody>
                </table>
              </div>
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
                    <button
                      type="button"
                      className="join-item btn btn-disabled"
                    >
                      Page {data.currentPage} of {pages}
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
            </>
          ) : (
            <div className="text-center py-12 text-base-content/60">
              <i className="fa-solid fa-scroll text-6xl opacity-30 mb-4" />
              <p className="text-xl">No logs found</p>
              <p className="text-sm mt-2 opacity-70">
                {data.currentLevel !== "all"
                  ? `No ${data.currentLevel} level logs in this file`
                  : "Logs will appear here as events occur"}
              </p>
            </div>
          )}
        </div>
      </section>
    </>
  );
}

function AuditLogTab() {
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

  const load = useCallback(async (page, appliedFilters) => {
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
      setError(err.message || "Failed to load audit log");
    }
  }, []);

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
          Every action, who did it, when, and how it went. Total:{" "}
          <strong>{total.toLocaleString()}</strong> entries.
        </p>
        <button
          type="button"
          className="btn btn-ghost btn-sm gap-1 shrink-0"
          onClick={() => load(currentPage, filters)}
        >
          <i className="fa-solid fa-arrows-rotate" /> Refresh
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
                <span className="label-text text-xs">Search</span>
              </label>
              <input
                id="search"
                type="text"
                value={form.q}
                onChange={(event) =>
                  setForm({ ...form, q: event.target.value })
                }
                className="input input-sm input-bordered"
                placeholder="URL, action..."
              />
            </div>
            <div className="form-control">
              <label htmlFor="category" className="label py-0">
                <span className="label-text text-xs">Category</span>
              </label>
              <select
                id="category"
                value={form.category}
                onChange={(event) =>
                  setForm({ ...form, category: event.target.value })
                }
                className="select select-sm select-bordered"
              >
                <option value="">All</option>
                {AUDIT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-control">
              <label htmlFor="result" className="label py-0">
                <span className="label-text text-xs">Result</span>
              </label>
              <select
                id="result"
                value={form.result}
                onChange={(event) =>
                  setForm({ ...form, result: event.target.value })
                }
                className="select select-sm select-bordered"
              >
                <option value="">All</option>
                <option value="success">✅ Success</option>
                <option value="warning">⚠️ Warning</option>
                <option value="failure">❌ Failure</option>
              </select>
            </div>
            <div className="form-control">
              <label htmlFor="user" className="label py-0">
                <span className="label-text text-xs">User</span>
              </label>
              <input
                id="user"
                type="text"
                value={form.user}
                onChange={(event) =>
                  setForm({ ...form, user: event.target.value })
                }
                className="input input-sm input-bordered w-28"
                placeholder="username"
              />
            </div>
            <button
              type="submit"
              className="btn btn-sm btn-primary gap-1 self-end"
            >
              <i className="fa-solid fa-filter" /> Filter
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost self-end"
              onClick={clearFilters}
            >
              Clear
            </button>
          </div>
        </div>
      </form>

      <div className="card bg-base-100 border border-base-200 shadow">
        <div className="card-body p-0">
          <div className="overflow-x-auto">
            <table className="table table-sm table-zebra">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>User</th>
                  <th>Action</th>
                  <th className="hidden sm:table-cell">Category</th>
                  <th>Result</th>
                  <th className="hidden md:table-cell">Method</th>
                  <th className="hidden lg:table-cell">URL</th>
                  <th className="hidden md:table-cell">Status</th>
                  <th className="hidden lg:table-cell">IP</th>
                  <th className="hidden lg:table-cell">Duration</th>
                </tr>
              </thead>
              <tbody>
                {logs.length === 0 && (
                  <tr>
                    <td
                      colSpan="10"
                      className="text-center py-12 text-base-content/40"
                    >
                      <i className="fa-solid fa-inbox text-4xl block mb-3" />
                      No audit logs found
                    </td>
                  </tr>
                )}
                {logs.map((log) => (
                  <tr key={log._id} className="hover">
                    <td className="text-xs whitespace-nowrap text-base-content/60">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td>
                      <div className="flex items-center gap-1">
                        <div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center text-primary text-xs">
                          <i
                            className="fa-solid fa-user"
                            style={{ fontSize: 8 }}
                          />
                        </div>
                        <span className="text-xs font-mono">
                          {log.user || "anon"}
                        </span>
                      </div>
                    </td>
                    <td>
                      <details className="text-xs">
                        <summary className="cursor-pointer font-mono text-primary">
                          {log.action}
                        </summary>
                        {log.details && Object.keys(log.details).length > 0 && (
                          <pre className="text-xs bg-base-200 rounded p-2 mt-1 max-h-40 overflow-auto">
                            {JSON.stringify(log.details, null, 2)}
                          </pre>
                        )}
                        {log.errorMsg && (
                          <p className="text-error text-xs mt-1">
                            {log.errorMsg}
                          </p>
                        )}
                      </details>
                    </td>
                    <td className="hidden sm:table-cell">
                      <span className="badge badge-xs badge-ghost">
                        {log.category}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`badge badge-xs ${auditResultBadgeClass(log.result)}`}
                      >
                        {log.result}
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
                      {log.duration ? `${log.duration}ms` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <div className="flex justify-center gap-2 p-4 border-t border-base-200 flex-wrap">
              {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
                <button
                  type="button"
                  key={p}
                  className={`btn btn-xs ${currentPage === p ? "btn-primary" : "btn-ghost"}`}
                  onClick={() => load(p, filters)}
                >
                  {p}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export default function Logs() {
  const [tab, setTab] = useState("system");

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-scroll text-primary" />
              Logs
            </h1>
            <p className="text-base-content/60 mt-1">
              System events and the user-action audit trail
            </p>
          </div>
          <div role="tablist" className="tabs tabs-boxed w-full sm:w-fit">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "system"}
              className={`tab gap-2 ${tab === "system" ? "tab-active" : ""}`}
              onClick={() => setTab("system")}
            >
              <i className="fa-solid fa-server" /> System
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "audit"}
              className={`tab gap-2 ${tab === "audit" ? "tab-active" : ""}`}
              onClick={() => setTab("audit")}
            >
              <i className="fa-solid fa-clipboard-list" /> Audit
            </button>
          </div>
        </div>

        {tab === "system" ? <SystemLogsTab /> : <AuditLogTab />}
      </div>
    </DashboardLayout>
  );
}
