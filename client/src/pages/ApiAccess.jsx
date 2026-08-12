import { useCallback, useEffect, useId, useRef, useState } from "react";
import ActionMenu from "../components/ActionMenu.jsx";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import DataTable from "../components/DataTable.jsx";
import {
  CLICKABLE_ROW_CLASS,
  DetailFacts,
  DetailRow,
  DetailsDialog,
  rowClickProps,
} from "../components/DetailsModal.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import { usePasswordGate } from "../components/PasswordGate.jsx";
import { useToast } from "../components/Toast.jsx";
import { api } from "../lib/api.js";
import { formatCount, formatDate } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";

const emptyCreate = {
  name: "",
  expiresIn: "",
  maxRequests: "",
  rateLimit: 100,
  allowedIps: "",
};
const emptyEdit = {
  name: "",
  maxRequests: "",
  rateLimit: "",
  allowedIps: "",
};

function parseAllowedIps(value) {
  return [
    ...new Set(
      value
        .split(/[\n,]/)
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  ];
}

function errorMessage(data, fallback) {
  return data?.error?.message || data?.error || fallback;
}

export default function ApiAccess() {
  const { t } = useTranslation();
  const { confirm } = useAppDialog();
  const { runGuarded } = usePasswordGate();
  const createModal = useRef(null);
  const editModal = useRef(null);
  const successModal = useRef(null);
  const detailsModal = useRef(null);
  const [details, setDetails] = useState(null);
  const [tokens, setTokens] = useState([]);
  const [form, setForm] = useState(emptyCreate);
  const [editForm, setEditForm] = useState(emptyEdit);
  const [editTokenId, setEditTokenId] = useState(null);
  const [createdToken, setCreatedToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [editErrorMsg, setEditErrorMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const { notify } = useToast();

  const loadTokens = useCallback(async () => {
    try {
      const response = await api("/api/auth/tokens");
      const data = await response.json();
      if (!data.success)
        throw new Error(errorMessage(data, t("apiAccess.loadFailed")));
      setTokens(data.data || []);
    } catch (error) {
      setErrorMsg(error.message);
    }
  }, [t]);

  useEffect(() => {
    loadTokens();
  }, [loadTokens]);

  /**
   * Dismiss the one-time key dialog.
   *
   * Clearing `createdToken` is the point, not the reload: a closed `<dialog>`
   * is only `display: none`, so the plaintext key stayed in the document — and
   * in React state — for the rest of the session, long after the operator said
   * they had copied it. It is the one credential this app ever holds in
   * cleartext on the client, and nothing needs it once the dialog is shut.
   */
  function dismissGeneratedKey() {
    setCreatedToken("");
    setCopied(false);
    loadTokens();
  }

  function openCreateModal() {
    setForm(emptyCreate);
    setErrorMsg("");
    createModal.current?.showModal();
  }

  async function createToken(event) {
    event.preventDefault();
    setLoading(true);
    setErrorMsg("");
    try {
      const payload = {
        name: form.name,
        expiresIn: form.expiresIn ? parseInt(form.expiresIn, 10) : null,
        maxRequests: form.maxRequests ? parseInt(form.maxRequests, 10) : null,
        rateLimit: form.rateLimit ? parseInt(form.rateLimit, 10) : 100,
        allowedIps: parseAllowedIps(form.allowedIps),
      };
      // The password is asked for once per browser session and remembered by
      // the server, so it is not a field on this form.
      const data = await runGuarded(async () => {
        const response = await api("/api/auth/tokens", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        return response.json();
      });
      if (!data) return;
      if (!data.success)
        throw new Error(errorMessage(data, t("apiAccess.createFailed")));
      setCreatedToken(data.data.token);
      createModal.current?.close();
      successModal.current?.showModal();
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function openEditModal(id) {
    setEditLoading(true);
    setEditErrorMsg("");
    setEditTokenId(id);
    try {
      const response = await api(`/api/auth/tokens/${id}`);
      const data = await response.json();
      if (!data.success)
        throw new Error(errorMessage(data, t("apiAccess.loadOneFailed")));
      const token = data.data;
      setEditForm({
        name: token.name || "",
        maxRequests: token.max_requests || "",
        rateLimit: token.rate_limit || "",
        allowedIps: (token.allowedIps || []).join(", "),
      });
      editModal.current?.showModal();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setEditLoading(false);
    }
  }

  async function updateToken(event) {
    event.preventDefault();
    setEditLoading(true);
    setEditErrorMsg("");
    try {
      const payload = {
        name: editForm.name,
        maxRequests: editForm.maxRequests
          ? parseInt(editForm.maxRequests, 10)
          : null,
        rateLimit: editForm.rateLimit ? parseInt(editForm.rateLimit, 10) : 100,
        allowedIps: parseAllowedIps(editForm.allowedIps),
      };
      const response = await api(`/api/auth/tokens/${editTokenId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!data.success)
        throw new Error(errorMessage(data, t("apiAccess.updateFailed")));
      editModal.current?.close();
      await loadTokens();
    } catch (error) {
      setEditErrorMsg(error.message);
    } finally {
      setEditLoading(false);
    }
  }

  async function regenerateToken(id, name) {
    const accepted = await confirm({
      title: t("apiAccess.regenerateTitle"),
      message: t("apiAccess.regenerateBody", { name }),
      confirmLabel: t("apiAccess.regenerateConfirm"),
      tone: "warning",
    });
    if (!accepted) return;
    try {
      const data = await runGuarded(async () => {
        const response = await api(`/api/auth/tokens/${id}/regenerate`, {
          method: "POST",
        });
        return response.json();
      });
      if (!data) return;
      if (!data.success)
        throw new Error(errorMessage(data, t("apiAccess.regenerateFailed")));
      setCreatedToken(data.data.token);
      successModal.current?.showModal();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function deleteToken(id, name) {
    const accepted = await confirm({
      title: t("apiAccess.deleteTitle"),
      message: t("apiAccess.deleteBody", { name }),
      confirmLabel: t("apiAccess.deleteConfirm"),
      tone: "danger",
    });
    if (!accepted) return;
    try {
      const response = await api(`/api/auth/tokens/${id}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (!data.success)
        throw new Error(errorMessage(data, t("apiAccess.deleteFailed")));
      await loadTokens();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function copyToken() {
    await navigator.clipboard.writeText(createdToken);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        {/* Three buttons plus a heading do not fit on one line at tablet
            width, and `sm:flex-row` put them there anyway — so the row grew
            past the page. It wraps now, and the heading can shrink. */}
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="min-w-0">
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-key text-primary" />
              {t("nav.apiAccess")}
            </h1>
            <p className="text-base-content/70 mt-1">
              {t("apiAccess.subtitle")}
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
            {/* A plain anchor, not a router link: the reference is a server
                rendered page outside the SPA, and it is public so it can be
                handed to whoever is writing the integration. */}
            <a
              href="/docs/api"
              target="_blank"
              rel="noreferrer"
              className="btn btn-outline gap-2"
            >
              <i className="fa-solid fa-book" />
              {t("apiAccess.reference")}
            </a>
            <a href="/docs/postman" className="btn btn-outline gap-2" download>
              <i className="fa-solid fa-download" />
              {t("apiAccess.postman")}
            </a>
            <button
              type="button"
              className="btn btn-primary gap-2"
              onClick={openCreateModal}
            >
              <i className="fa-solid fa-plus" />
              {t("apiAccess.newKey")}
            </button>
          </div>
        </div>
        {errorMsg && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{errorMsg}</span>
          </div>
        )}
        <div className="card border border-base-200 bg-base-100 shadow-xl">
          <div className="divide-y divide-base-200 md:hidden">
            {tokens.length === 0 && (
              <div className="px-4 py-10 text-center text-base-content/60">
                <i className="fa-solid fa-key mb-2 block text-4xl opacity-20" />
                {t("apiAccess.empty")}
              </div>
            )}
            {tokens.map((token) => (
              <article key={token.id} className="space-y-4 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate font-bold">{token.name}</h2>
                    <code className="text-xs text-base-content/60">
                      {token.key_prefix || t("settings.notAvailable")}
                    </code>
                  </div>
                  {token.is_active ? (
                    <span className="badge badge-success badge-sm shrink-0 gap-1">
                      <i className="fa-solid fa-check" />{" "}
                      {t("apiAccess.active")}
                    </span>
                  ) : (
                    <span className="badge badge-error badge-sm shrink-0 gap-1">
                      <i className="fa-solid fa-ban" /> {t("apiAccess.revoked")}
                    </span>
                  )}
                </div>

                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <div>
                    <dt className="text-xs text-base-content/55">
                      {t("queue.created")}
                    </dt>
                    <dd>{formatDate(token.created_at)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-base-content/55">
                      {t("apiAccess.expires")}
                    </dt>
                    <dd>
                      {token.expires_at
                        ? formatDate(token.expires_at)
                        : t("common.never")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-base-content/55">
                      {t("apiAccess.usage")}
                    </dt>
                    <dd dir="ltr">
                      {formatCount(token.usage_count)} /{" "}
                      {token.max_requests
                        ? formatCount(token.max_requests)
                        : "∞"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-base-content/55">
                      {t("apiAccess.rateLimit")}
                    </dt>
                    <dd>
                      {token.rate_limit
                        ? t("apiAccess.perMinute", {
                            value: formatCount(token.rate_limit),
                          })
                        : "—"}
                    </dd>
                  </div>
                </dl>

                <div className="flex flex-wrap gap-2">
                  {token.is_active && (
                    <>
                      <button
                        type="button"
                        className="btn btn-outline btn-xs gap-1"
                        onClick={() => openEditModal(token.id)}
                      >
                        <i className="fa-solid fa-pen" /> {t("common.edit")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-warning btn-xs gap-1"
                        onClick={() => regenerateToken(token.id, token.name)}
                      >
                        <i className="fa-solid fa-rotate" />{" "}
                        {t("apiAccess.regenerate")}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-error btn-xs gap-1"
                    onClick={() => deleteToken(token.id, token.name)}
                  >
                    <i className="fa-solid fa-trash" /> {t("common.delete")}
                  </button>
                </div>
              </article>
            ))}
          </div>
          <div className="hidden overflow-visible md:block">
            <DataTable
              columns={[
                t("common.name"),
                t("apiAccess.tokenPrefix"),
                t("queue.created"),
                t("apiAccess.expires"),
                t("apiAccess.usage"),
                t("common.status"),
                t("common.actions"),
              ]}
              empty={tokens.length === 0}
              emptyIcon="fa-key"
              emptyText={t("apiAccess.empty")}
              // `overflow-x-auto` like every other table. This was
              // `overflow-visible` back when the row menu was a CSS-anchored
              // dropdown that a scroll box clipped; `ActionMenu` portals to
              // `document.body` now, so the only thing that survived was a
              // six-column table pushing the whole page sideways on a tablet.
              containerClassName="overflow-x-auto"
            >
              {tokens.map((token) => (
                <tr
                  key={token.id}
                  className={`hover ${CLICKABLE_ROW_CLASS}`}
                  {...rowClickProps(() => {
                    setDetails(token);
                    detailsModal.current?.showModal();
                  })}
                >
                  <td className="font-bold">{token.name}</td>
                  <td className="font-mono text-xs">
                    {token.key_prefix || t("settings.notAvailable")}
                  </td>
                  <td className="text-sm">{formatDate(token.created_at)}</td>
                  <td className="text-sm">
                    {token.expires_at
                      ? formatDate(token.expires_at)
                      : t("common.never")}
                  </td>
                  <td>
                    <div className="flex flex-col gap-1">
                      <span className="badge badge-sm badge-ghost">
                        {t("apiAccess.requestCount", {
                          used: formatCount(token.usage_count),
                          max: token.max_requests
                            ? formatCount(token.max_requests)
                            : "∞",
                        })}
                      </span>
                      {token.rate_limit && (
                        <span className="text-xs opacity-70">
                          {t("apiAccess.perMinute", {
                            value: formatCount(token.rate_limit),
                          })}
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    {token.is_active ? (
                      <span className="badge badge-success badge-sm gap-1">
                        <i className="fa-solid fa-check" />{" "}
                        {t("apiAccess.active")}
                      </span>
                    ) : (
                      <span className="badge badge-error badge-sm gap-1">
                        <i className="fa-solid fa-ban" />{" "}
                        {t("apiAccess.revoked")}
                      </span>
                    )}
                  </td>
                  <td>
                    <ActionMenu
                      label={t("apiAccess.rowActions", { name: token.name })}
                      buttonClassName="btn btn-ghost btn-xs btn-circle"
                      menuClassName="w-44"
                    >
                      {token.is_active && (
                        <>
                          <li>
                            <button
                              type="button"
                              className="gap-2"
                              onClick={() => openEditModal(token.id)}
                            >
                              <i className="fa-solid fa-pen" />{" "}
                              {t("apiAccess.editSettings")}
                            </button>
                          </li>
                          <li>
                            <button
                              type="button"
                              className="gap-2 text-warning"
                              onClick={() =>
                                regenerateToken(token.id, token.name)
                              }
                            >
                              <i className="fa-solid fa-rotate" />{" "}
                              {t("apiAccess.regenerateKey")}
                            </button>
                          </li>
                        </>
                      )}
                      <li>
                        <button
                          type="button"
                          className="text-error gap-2"
                          onClick={() => deleteToken(token.id, token.name)}
                        >
                          <i className="fa-solid fa-trash" />{" "}
                          {t("common.delete")}
                        </button>
                      </li>
                    </ActionMenu>
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>
        </div>
        <dialog
          ref={createModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <h3 className="font-bold text-lg mb-4">
              {t("apiAccess.createTitle")}
            </h3>
            <form onSubmit={createToken}>
              <div className="space-y-4">
                <Input
                  label={t("common.name")}
                  required
                  value={form.name}
                  onChange={(name) => setForm({ ...form, name })}
                  placeholder={t("apiAccess.namePlaceholder")}
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label={t("apiAccess.expiresIn")}
                    type="number"
                    value={form.expiresIn}
                    onChange={(expiresIn) => setForm({ ...form, expiresIn })}
                    placeholder={t("apiAccess.emptyNever")}
                  />
                  <Input
                    label={t("apiAccess.maxRequests")}
                    type="number"
                    value={form.maxRequests}
                    onChange={(maxRequests) =>
                      setForm({ ...form, maxRequests })
                    }
                    placeholder={t("apiAccess.emptyUnlimited")}
                  />
                </div>
                <Input
                  label={t("apiAccess.rateLimitField")}
                  type="number"
                  value={form.rateLimit}
                  onChange={(rateLimit) => setForm({ ...form, rateLimit })}
                  placeholder={t("apiAccess.rateLimitPlaceholder")}
                />
                <Input
                  label={t("apiAccess.allowedIps")}
                  value={form.allowedIps}
                  onChange={(allowedIps) => setForm({ ...form, allowedIps })}
                  placeholder={t("apiAccess.allowedIpsPlaceholder")}
                />
              </div>
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => createModal.current?.close()}
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={loading}
                >
                  {loading && <span className="loading loading-spinner" />}
                  {t("common.create")}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop
            modalRef={createModal}
            label={t("apiAccess.closeForm")}
          />
        </dialog>
        <dialog ref={editModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box">
            <h3 className="font-bold text-lg mb-4">
              {t("apiAccess.editTitle")}
            </h3>
            <form onSubmit={updateToken}>
              <div className="space-y-4">
                <Input
                  label={t("common.name")}
                  required
                  value={editForm.name}
                  onChange={(name) => setEditForm({ ...editForm, name })}
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label={t("apiAccess.maxRequests")}
                    type="number"
                    value={editForm.maxRequests}
                    onChange={(maxRequests) =>
                      setEditForm({ ...editForm, maxRequests })
                    }
                    placeholder={t("apiAccess.unlimited")}
                  />
                  <Input
                    label={t("apiAccess.rateLimitField")}
                    type="number"
                    value={editForm.rateLimit}
                    onChange={(rateLimit) =>
                      setEditForm({ ...editForm, rateLimit })
                    }
                  />
                </div>
                <Input
                  label={t("apiAccess.allowedIps")}
                  value={editForm.allowedIps}
                  onChange={(allowedIps) =>
                    setEditForm({ ...editForm, allowedIps })
                  }
                  placeholder={t("apiAccess.allowedIpsPlaceholder")}
                />
                {editErrorMsg && (
                  <div className="label">
                    <span className="text-sm text-error">{editErrorMsg}</span>
                  </div>
                )}
              </div>
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => editModal.current?.close()}
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={editLoading}
                >
                  {editLoading && <span className="loading loading-spinner" />}
                  {t("common.saveChanges")}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop
            modalRef={editModal}
            label={t("apiAccess.closeEditor")}
          />
        </dialog>
        <dialog
          ref={successModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box border border-success">
            <h3 className="font-bold text-lg text-success flex items-center gap-2">
              <i className="fa-solid fa-check-circle" />{" "}
              {t("apiAccess.created")}
            </h3>
            <p className="py-4 text-sm">{t("apiAccess.createdHint")}</p>
            <div className="bg-base-200 p-4 rounded-lg flex items-center gap-2 relative group">
              <code className="font-mono text-sm break-all flex-1 pe-5">
                {createdToken}
              </code>
              <button
                type="button"
                className="btn btn-square btn-sm btn-ghost absolute end-2 top-2"
                onClick={copyToken}
              >
                <i
                  className={`fa-solid ${copied ? "fa-check text-success" : "fa-copy"}`}
                />
              </button>
            </div>
            <div className="modal-action">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  successModal.current?.close();
                  dismissGeneratedKey();
                }}
              >
                {t("common.done")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={successModal}
            label={t("apiAccess.closeGenerated")}
            onClose={dismissGeneratedKey}
          />
        </dialog>

        <DetailsDialog
          modalRef={detailsModal}
          title={t("apiAccess.detailsTitle")}
          icon="fa-key"
        >
          {details && (
            <>
              <p className="flex items-center gap-2 text-sm font-medium">
                <span className="min-w-0 truncate">{details.name}</span>
                <span className="ms-auto">
                  {details.is_active ? (
                    <span className="badge badge-success badge-sm gap-1">
                      <i className="fa-solid fa-check" />
                      {t("apiAccess.active")}
                    </span>
                  ) : (
                    <span className="badge badge-error badge-sm gap-1">
                      <i className="fa-solid fa-ban" />
                      {t("apiAccess.revoked")}
                    </span>
                  )}
                </span>
              </p>

              <DetailRow
                label={t("apiAccess.tokenPrefix")}
                value={details.key_prefix}
              />

              <DetailFacts
                items={[
                  {
                    label: t("apiAccess.usage"),
                    value: t("apiAccess.requestCount", {
                      used: formatCount(details.usage_count),
                      max: details.max_requests
                        ? formatCount(details.max_requests)
                        : "∞",
                    }),
                  },
                  {
                    label: t("apiAccess.rateLimit"),
                    value: details.rate_limit
                      ? t("apiAccess.perMinute", {
                          value: formatCount(details.rate_limit),
                        })
                      : null,
                  },
                  {
                    label: t("apiAccess.allowedIps"),
                    value:
                      details.allowedIps?.length > 0 ? (
                        <span dir="ltr">{details.allowedIps.join(", ")}</span>
                      ) : null,
                  },
                  {
                    label: t("details.lastUsed"),
                    value: details.last_used
                      ? formatDate(details.last_used)
                      : t("details.notYet"),
                  },
                  {
                    label: t("apiAccess.expires"),
                    value: details.expires_at
                      ? formatDate(details.expires_at)
                      : t("common.never"),
                  },
                  {
                    label: t("details.created"),
                    value: details.created_at
                      ? `${formatDate(details.created_at)}${
                          details.createdBy ? ` — ${details.createdBy}` : ""
                        }`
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

function Input({
  label,
  type = "text",
  value,
  onChange,
  placeholder,
  required,
  icon,
}) {
  const fieldId = useId();

  return (
    <div className="form-control">
      <label htmlFor={fieldId} className="label">
        <span>
          {icon && <i className={`fa-solid ${icon} me-2`} />}
          {label}
        </span>
      </label>
      <input
        autoComplete="off"
        id={fieldId}
        type={type}
        className="input "
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        required={required}
      />
    </div>
  );
}
