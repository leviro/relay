import { useCallback, useEffect, useId, useRef, useState } from "react";

import DashboardLayout from "../components/DashboardLayout.jsx";
import ToastHost, { useToast } from "../components/Toast.jsx";
import { api } from "../lib/api.js";

const emptyCreate = {
  name: "",
  expiresIn: "",
  maxRequests: "",
  rateLimit: 100,
  password: "",
};
const emptyEdit = { name: "", maxRequests: "", rateLimit: "" };

function errorMessage(data, fallback) {
  return data?.error?.message || data?.error || fallback;
}

export default function ApiAccess() {
  const createModal = useRef(null);
  const editModal = useRef(null);
  const successModal = useRef(null);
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
  const [menuId, setMenuId] = useState(null);
  const { toasts, notify, dismiss } = useToast();

  useEffect(() => {
    if (menuId === null) return;
    const close = () => setMenuId(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [menuId]);

  const loadTokens = useCallback(async () => {
    try {
      const response = await api("/api/auth/tokens");
      const data = await response.json();
      if (!data.success)
        throw new Error(errorMessage(data, "Failed to load API keys"));
      setTokens(data.data || []);
    } catch (error) {
      setErrorMsg(error.message);
    }
  }, []);

  useEffect(() => {
    loadTokens();
  }, [loadTokens]);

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
        password: form.password,
      };
      const response = await api("/api/auth/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!data.success)
        throw new Error(errorMessage(data, "Failed to create token"));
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
        throw new Error(errorMessage(data, "Failed to load token"));
      const token = data.data;
      setEditForm({
        name: token.name || "",
        maxRequests: token.max_requests || "",
        rateLimit: token.rate_limit || "",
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
      };
      const response = await api(`/api/auth/tokens/${editTokenId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!data.success)
        throw new Error(errorMessage(data, "Failed to update token"));
      editModal.current?.close();
      await loadTokens();
    } catch (error) {
      setEditErrorMsg(error.message);
    } finally {
      setEditLoading(false);
    }
  }

  async function regenerateToken(id, name) {
    if (
      !window.confirm(
        `Regenerate the API key "${name}"? The current key will stop working immediately.`,
      )
    )
      return;
    try {
      const response = await api(`/api/auth/tokens/${id}/regenerate`, {
        method: "POST",
      });
      const data = await response.json();
      if (!data.success)
        throw new Error(errorMessage(data, "Failed to regenerate token"));
      setCreatedToken(data.data.token);
      successModal.current?.showModal();
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function deleteToken(id, name) {
    if (
      !window.confirm(
        `Permanently delete the API key "${name}"? This cannot be undone.`,
      )
    )
      return;
    try {
      const response = await api(`/api/auth/tokens/${id}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (!data.success)
        throw new Error(errorMessage(data, "Failed to delete token"));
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
      <div>
        <div className="flex flex-col sm:flex-row justify-between items-center gap-4 mb-6">
          <div>
            <h1 className="text-3xl font-bold flex items-center gap-3">
              <i className="fa-solid fa-key text-primary" />
              API Access
            </h1>
            <p className="text-base-content/70 mt-1">
              Manage API keys for external application access.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary gap-2"
            onClick={openCreateModal}
          >
            <i className="fa-solid fa-plus" />
            New API Key
          </button>
        </div>
        {errorMsg && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{errorMsg}</span>
          </div>
        )}
        <div className="card bg-base-100 shadow-xl border border-base-200">
          <div className="overflow-visible">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Token Prefix</th>
                  <th>Created</th>
                  <th>Expires</th>
                  <th>Usage</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tokens.length === 0 && (
                  <tr>
                    <td
                      colSpan="7"
                      className="text-center py-8 text-base-content/60"
                    >
                      <i className="fa-solid fa-key text-4xl mb-2 block opacity-20" />
                      No API keys found.
                    </td>
                  </tr>
                )}
                {tokens.map((token) => (
                  <tr key={token.id} className="hover">
                    <td className="font-bold">{token.name}</td>
                    <td className="font-mono text-xs">
                      {token.key_prefix || "N/A"}
                    </td>
                    <td className="text-sm">
                      {new Date(token.created_at).toLocaleDateString()}
                    </td>
                    <td className="text-sm">
                      {token.expires_at
                        ? new Date(token.expires_at).toLocaleDateString()
                        : "Never"}
                    </td>
                    <td>
                      <div className="flex flex-col gap-1">
                        <span className="badge badge-sm badge-ghost">
                          {token.usage_count} / {token.max_requests || "∞"} reqs
                        </span>
                        {token.rate_limit && (
                          <span className="text-xs opacity-70">
                            {token.rate_limit}/min
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      {token.is_active ? (
                        <span className="badge badge-success badge-sm gap-1">
                          <i className="fa-solid fa-check" /> Active
                        </span>
                      ) : (
                        <span className="badge badge-error badge-sm gap-1">
                          <i className="fa-solid fa-ban" /> Revoked
                        </span>
                      )}
                    </td>
                    <td>
                      <div
                        className={`dropdown dropdown-end${menuId === token.id ? " dropdown-open" : ""}`}
                      >
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs btn-circle"
                          onClick={(event) => {
                            event.stopPropagation();
                            setMenuId(menuId === token.id ? null : token.id);
                          }}
                        >
                          <i className="fa-solid fa-ellipsis-vertical" />
                        </button>
                        <ul className="dropdown-content z-50 menu p-2 shadow bg-base-100 rounded-box w-44 border border-base-200">
                          {token.is_active && (
                            <>
                              <li>
                                <button
                                  type="button"
                                  className="gap-2"
                                  onClick={() => openEditModal(token.id)}
                                >
                                  <i className="fa-solid fa-pen" /> Edit
                                  Settings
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
                                  Regenerate Key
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
                              <i className="fa-solid fa-trash" /> Delete
                            </button>
                          </li>
                        </ul>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <dialog ref={createModal} className="modal">
          <div className="modal-box">
            <h3 className="font-bold text-lg mb-4">Create New API Key</h3>
            <form onSubmit={createToken}>
              <div className="space-y-4">
                <Input
                  label="Name"
                  required
                  value={form.name}
                  onChange={(name) => setForm({ ...form, name })}
                  placeholder="e.g. Mobile App"
                />
                <div className="grid grid-cols-2 gap-4">
                  <Input
                    label="Expires In (Days)"
                    type="number"
                    value={form.expiresIn}
                    onChange={(expiresIn) => setForm({ ...form, expiresIn })}
                    placeholder="Empty = Never"
                  />
                  <Input
                    label="Max Requests"
                    type="number"
                    value={form.maxRequests}
                    onChange={(maxRequests) =>
                      setForm({ ...form, maxRequests })
                    }
                    placeholder="Empty = Unlimited"
                  />
                </div>
                <Input
                  label="Rate Limit (req/min)"
                  type="number"
                  value={form.rateLimit}
                  onChange={(rateLimit) => setForm({ ...form, rateLimit })}
                  placeholder="Default: 100"
                />
                <Input
                  label="Admin Password"
                  type="password"
                  required
                  value={form.password}
                  onChange={(password) => setForm({ ...form, password })}
                  placeholder="Required for verification"
                  icon="fa-lock text-warning"
                />
              </div>
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => createModal.current?.close()}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={loading}
                >
                  {loading && <span className="loading loading-spinner" />}
                  Create
                </button>
              </div>
            </form>
          </div>
          <form method="dialog" className="modal-backdrop">
            <button type="button">close</button>
          </form>
        </dialog>
        <dialog ref={editModal} className="modal">
          <div className="modal-box">
            <h3 className="font-bold text-lg mb-4">Edit API Key Settings</h3>
            <form onSubmit={updateToken}>
              <div className="space-y-4">
                <Input
                  label="Name"
                  required
                  value={editForm.name}
                  onChange={(name) => setEditForm({ ...editForm, name })}
                />
                <div className="grid grid-cols-2 gap-4">
                  <Input
                    label="Max Requests"
                    type="number"
                    value={editForm.maxRequests}
                    onChange={(maxRequests) =>
                      setEditForm({ ...editForm, maxRequests })
                    }
                    placeholder="Unlimited"
                  />
                  <Input
                    label="Rate Limit (req/min)"
                    type="number"
                    value={editForm.rateLimit}
                    onChange={(rateLimit) =>
                      setEditForm({ ...editForm, rateLimit })
                    }
                  />
                </div>
                {editErrorMsg && (
                  <div className="label">
                    <span className="label-text-alt text-error">
                      {editErrorMsg}
                    </span>
                  </div>
                )}
              </div>
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => editModal.current?.close()}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={editLoading}
                >
                  {editLoading && <span className="loading loading-spinner" />}
                  Save Changes
                </button>
              </div>
            </form>
          </div>
          <form method="dialog" className="modal-backdrop">
            <button type="button">close</button>
          </form>
        </dialog>
        <dialog ref={successModal} className="modal">
          <div className="modal-box border border-success">
            <h3 className="font-bold text-lg text-success flex items-center gap-2">
              <i className="fa-solid fa-check-circle" /> API Key Created
            </h3>
            <p className="py-4 text-sm">
              Please copy this key immediately. It will <strong>NOT</strong> be
              shown again.
            </p>
            <div className="bg-base-200 p-4 rounded-lg flex items-center gap-2 relative group">
              <code className="font-mono text-sm break-all flex-1 pr-5">
                {createdToken}
              </code>
              <button
                type="button"
                className="btn btn-square btn-sm btn-ghost absolute right-2 top-2"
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
                  loadTokens();
                }}
              >
                Done
              </button>
            </div>
          </div>
          <form method="dialog" className="modal-backdrop">
            <button type="button" onClick={loadTokens}>
              close
            </button>
          </form>
        </dialog>
        <ToastHost toasts={toasts} onDismiss={dismiss} />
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
        <span className="label-text">
          {icon && <i className={`fa-solid ${icon} mr-2`} />}
          {label}
        </span>
      </label>
      <input
        id={fieldId}
        type={type}
        className="input input-bordered"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        required={required}
      />
    </div>
  );
}
