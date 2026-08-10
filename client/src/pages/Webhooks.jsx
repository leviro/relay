import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import { usePasswordGate } from "../components/PasswordGate.jsx";
import { useToast } from "../components/Toast.jsx";
import { api, apiJson } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";

const EMPTY_FORM = { name: "", url: "", description: "", events: [] };

const STATUS_BADGE = {
  success: "badge-success",
  failed: "badge-error",
  never: "badge-ghost",
};

export default function Webhooks() {
  const { t } = useTranslation();
  const { confirm } = useAppDialog();
  const { runGuarded } = usePasswordGate();
  const { notify } = useToast();
  const formModal = useRef(null);
  const secretModal = useRef(null);
  const formId = useId();

  const [webhooks, setWebhooks] = useState([]);
  const [eventGroups, setEventGroups] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [revealedSecret, setRevealedSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await apiJson("/webhooks");
      setWebhooks(data.webhooks || []);
      setEventGroups(data.eventGroups || []);
      setError(null);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError(null);
    formModal.current?.showModal();
  }

  function openEdit(webhook) {
    setEditingId(webhook.id);
    setForm({
      name: webhook.name,
      url: webhook.url,
      description: webhook.description || "",
      events: [...webhook.events],
    });
    setError(null);
    formModal.current?.showModal();
  }

  function toggleEvent(name) {
    setForm((current) => ({
      ...current,
      events: current.events.includes(name)
        ? current.events.filter((event) => event !== name)
        : [...current.events, name],
    }));
  }

  async function save(event) {
    event.preventDefault();
    if (form.events.length === 0) {
      setError(t("webhooks.pickEvent"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // Creating one hands back a signing secret, so it asks for the admin
      // password (once per session). Editing an existing one does not mint
      // anything and is left alone.
      const request = () =>
        apiJson(editingId ? `/webhooks/${editingId}` : "/webhooks", {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        });
      const data = editingId ? await request() : await runGuarded(request);
      if (!data) return;
      formModal.current?.close();
      await load();
      // The secret exists in plaintext only in this response — after it, only
      // as ciphertext the sender decrypts — so it is shown once, deliberately
      // in a modal the operator has to dismiss.
      if (data.secret) revealSecret(data.secret);
      else notify(t("webhooks.saved"), "success");
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  function revealSecret(secret) {
    setRevealedSecret(secret);
    setCopied(false);
    secretModal.current?.showModal();
  }

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(revealedSecret);
      setCopied(true);
    } catch {
      notify(t("webhooks.copyFailed"), "error");
    }
  }

  async function rotateSecret(webhook) {
    const accepted = await confirm({
      title: t("webhooks.rotateTitle"),
      message: t("webhooks.rotateBody"),
      confirmLabel: t("webhooks.rotateConfirm"),
      tone: "danger",
    });
    if (!accepted) return;
    try {
      const data = await runGuarded(() =>
        apiJson(`/webhooks/${webhook.id}/secret`, { method: "POST" }),
      );
      if (!data) return;
      await load();
      revealSecret(data.secret);
    } catch (rotateError) {
      notify(rotateError.message, "error");
    }
  }

  async function sendTest(webhook) {
    try {
      const data = await apiJson(`/webhooks/${webhook.id}/test`, {
        method: "POST",
      });
      notify(
        t("webhooks.testOk", { status: formatCount(data.status || 200) }),
        "success",
      );
      await load();
    } catch (testError) {
      notify(testError.message, "error");
    }
  }

  async function toggleEnabled(webhook) {
    try {
      await apiJson(`/webhooks/${webhook.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !webhook.enabled }),
      });
      await load();
    } catch (toggleError) {
      notify(toggleError.message, "error");
    }
  }

  async function remove(webhook) {
    const accepted = await confirm({
      title: t("webhooks.deleteTitle"),
      message: t("webhooks.deleteBody", { name: webhook.name }),
      confirmLabel: t("webhooks.deleteConfirm"),
      tone: "danger",
    });
    if (!accepted) return;
    try {
      const response = await api(`/webhooks/${webhook.id}`, {
        method: "DELETE",
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      notify(t("webhooks.deleted"), "success");
      await load();
    } catch (deleteError) {
      notify(deleteError.message, "error");
    }
  }

  return (
    <DashboardLayout>
      <div className="flex w-full flex-1 flex-col py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-tower-broadcast text-primary" />
              {t("webhooks.title")}
            </h1>
            <p className="text-base-content/60 mt-1">
              {t("webhooks.subtitle")}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary gap-2 w-full sm:w-auto"
            onClick={openCreate}
          >
            <i className="fa-solid fa-plus" />
            {t("webhooks.add")}
          </button>
        </div>

        {error && !formModal.current?.open && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
          </div>
        )}

        {webhooks.length === 0 ? (
          <div className="card bg-base-100 shadow-xl">
            <div className="card-body items-center text-center py-16">
              <i className="fa-solid fa-tower-broadcast text-5xl text-base-content/20" />
              <p className="text-base-content/60">{t("webhooks.empty")}</p>
              <p className="text-sm text-base-content/50 max-w-md">
                {t("webhooks.emptyHint")}
              </p>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {webhooks.map((webhook) => (
              // `min-w-0`: a grid track is `minmax(auto, 1fr)`, and `auto`
              // means min-*content* — so a long destination URL widened the
              // card past the page and the `truncate` on it never fired.
              <article
                key={webhook.id}
                className="card min-w-0 bg-base-100 shadow-xl animate-fade-in-up"
              >
                <div className="card-body gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate font-bold">{webhook.name}</h2>
                      {/* A URL is an identifier: bidi reordering makes one
                          unreadable, so it is pinned to LTR in both locales. */}
                      <code
                        dir="ltr"
                        className="block truncate text-xs text-base-content/60"
                      >
                        {webhook.url}
                      </code>
                    </div>
                    <span
                      className={`badge badge-sm shrink-0 gap-1 ${
                        webhook.enabled ? "badge-success" : "badge-ghost"
                      }`}
                    >
                      <i
                        className={`fa-solid ${webhook.enabled ? "fa-check" : "fa-pause"}`}
                      />
                      {webhook.enabled
                        ? t("webhooks.enabled")
                        : t("webhooks.disabled")}
                    </span>
                  </div>

                  {webhook.disabledReason && (
                    <div className="alert alert-warning py-2 text-xs">
                      <i className="fa-solid fa-triangle-exclamation" />
                      <span>{webhook.disabledReason}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1">
                    {webhook.events.map((name) => (
                      <span key={name} className="badge badge-outline badge-sm">
                        {t(`webhookEvent.${name}`, { defaultValue: name })}
                      </span>
                    ))}
                  </div>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                    <div>
                      <dt className="text-xs text-base-content/55">
                        {t("webhooks.lastDelivery")}
                      </dt>
                      <dd>
                        <span
                          className={`badge badge-sm ${STATUS_BADGE[webhook.lastStatus] || "badge-ghost"}`}
                        >
                          {t(`webhooks.status.${webhook.lastStatus}`, {
                            defaultValue: webhook.lastStatus,
                          })}
                        </span>
                        {webhook.lastDeliveryAt && (
                          <span className="ms-2 text-xs text-base-content/60">
                            {formatDateTime(webhook.lastDeliveryAt)}
                          </span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-base-content/55">
                        {t("webhooks.counts")}
                      </dt>
                      <dd dir="ltr">
                        <span className="text-success">
                          {formatCount(webhook.deliveredCount)}
                        </span>{" "}
                        / {formatCount(webhook.failedCount)}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-xs text-base-content/55">
                        {t("webhooks.secret")}
                      </dt>
                      <dd>
                        <code dir="ltr" className="text-xs">
                          {webhook.secretHint || t("settings.notAvailable")}
                        </code>
                      </dd>
                    </div>
                  </dl>

                  {webhook.lastError && (
                    <p className="text-xs text-error break-words">
                      {webhook.lastError}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn btn-outline btn-xs gap-1"
                      onClick={() => sendTest(webhook)}
                    >
                      <i className="fa-solid fa-paper-plane" />
                      {t("webhooks.test")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-xs gap-1"
                      onClick={() => openEdit(webhook)}
                    >
                      <i className="fa-solid fa-pen" />
                      {t("common.edit")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-xs gap-1"
                      onClick={() => toggleEnabled(webhook)}
                    >
                      <i
                        className={`fa-solid ${webhook.enabled ? "fa-pause" : "fa-play"}`}
                      />
                      {webhook.enabled
                        ? t("webhooks.disable")
                        : t("webhooks.enable")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-warning btn-xs gap-1"
                      onClick={() => rotateSecret(webhook)}
                    >
                      <i className="fa-solid fa-rotate" />
                      {t("webhooks.rotate")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-error btn-xs gap-1"
                      onClick={() => remove(webhook)}
                    >
                      <i className="fa-solid fa-trash" />
                      {t("common.delete")}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        <dialog ref={formModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box max-w-2xl">
            <h3 className="font-bold text-lg flex items-center gap-2">
              <i className="fa-solid fa-tower-broadcast text-primary" />
              {editingId ? t("webhooks.editTitle") : t("webhooks.addTitle")}
            </h3>

            <form className="mt-4 space-y-4" onSubmit={save}>
              <div className="form-control">
                <label className="label" htmlFor={`${formId}-name`}>
                  <span>{t("webhooks.name")}</span>
                </label>
                <input
                  autoComplete="off"
                  id={`${formId}-name`}
                  className="input w-full"
                  value={form.name}
                  maxLength={100}
                  required
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                />
              </div>

              <div className="form-control">
                <label className="label" htmlFor={`${formId}-url`}>
                  <span>{t("webhooks.url")}</span>
                </label>
                <input
                  autoComplete="url"
                  id={`${formId}-url`}
                  type="url"
                  dir="ltr"
                  className="input w-full font-mono text-sm"
                  placeholder="https://example.com/hooks/whatsapp"
                  value={form.url}
                  required
                  onChange={(event) =>
                    setForm({ ...form, url: event.target.value })
                  }
                />
                <span className="label text-xs text-base-content/60">
                  {t("webhooks.urlHint")}
                </span>
              </div>

              <fieldset className="form-control">
                <legend className="label">
                  <span>{t("webhooks.events")}</span>
                </legend>
                <div className="space-y-3">
                  {eventGroups.map((group) => (
                    <div key={group.key}>
                      <p className="text-xs font-semibold text-base-content/60 mb-1">
                        {t(`webhooks.group.${group.key}`, {
                          defaultValue: group.key,
                        })}
                      </p>
                      <div className="grid gap-1 sm:grid-cols-2">
                        {group.events.map((name) => (
                          <label
                            key={name}
                            className="label cursor-pointer justify-start gap-2"
                          >
                            <input
                              type="checkbox"
                              className="checkbox checkbox-sm"
                              checked={form.events.includes(name)}
                              onChange={() => toggleEvent(name)}
                            />
                            <span className="text-sm">
                              {t(`webhookEvent.${name}`, {
                                defaultValue: name,
                              })}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </fieldset>

              <div className="form-control">
                <label className="label" htmlFor={`${formId}-description`}>
                  <span>{t("webhooks.description")}</span>
                </label>
                <textarea
                  id={`${formId}-description`}
                  className="textarea w-full"
                  rows={2}
                  maxLength={500}
                  value={form.description}
                  onChange={(event) =>
                    setForm({ ...form, description: event.target.value })
                  }
                />
              </div>

              {error && (
                <div className="alert alert-error py-2 text-sm">
                  <i className="fa-solid fa-circle-xmark" />
                  <span>{error}</span>
                </div>
              )}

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
                  className="btn btn-primary gap-2"
                  disabled={saving}
                >
                  <i className="fa-solid fa-check" />
                  {t("common.save")}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop modalRef={formModal} label={t("webhooks.closeForm")} />
        </dialog>

        <dialog
          ref={secretModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <h3 className="font-bold text-lg flex items-center gap-2">
              <i className="fa-solid fa-key text-warning" />
              {t("webhooks.secretTitle")}
            </h3>
            <p className="text-sm text-base-content/70 mt-2">
              {t("webhooks.secretOnce")}
            </p>
            <div className="mt-4 flex items-center gap-2">
              <code
                dir="ltr"
                className="flex-1 break-all rounded-box bg-base-200 p-3 text-xs"
              >
                {revealedSecret}
              </code>
              <button
                type="button"
                className="btn btn-square btn-sm"
                aria-label={t("common.copy")}
                onClick={copySecret}
              >
                <i
                  className={`fa-solid ${copied ? "fa-check text-success" : "fa-copy"}`}
                />
              </button>
            </div>
            <p className="mt-3 text-xs text-base-content/60">
              {t("webhooks.secretUsage")}
            </p>
            <div className="modal-action">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => secretModal.current?.close()}
              >
                {t("webhooks.secretSaved")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={secretModal}
            label={t("webhooks.closeSecret")}
          />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
