import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import ActionMenu from "../components/ActionMenu.jsx";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import SearchableSelect from "../components/SearchableSelect.jsx";
import { api, apiJson } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";

const EMPTY_FORM = {
  name: "",
  text: "",
  messageType: "text",
  caption: "",
  category: "general",
  description: "",
};
const MESSAGE_TYPES = ["text", "image", "video", "document"];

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

/** Placeholders actually written in the message body, in order of appearance. */
function detectVariables(text) {
  return [
    ...new Set(
      (text.match(/\{\{([a-zA-Z0-9_]+)\}\}/g) || []).map((v) => v.slice(2, -2)),
    ),
  ];
}

export default function TemplatesV2() {
  const { t } = useTranslation();
  const createModal = useRef(null);
  const editModal = useRef(null);
  const historyModal = useRef(null);
  const previewModal = useRef(null);
  const bulkModal = useRef(null);
  const navigate = useNavigate();
  const { confirm } = useAppDialog();

  const [templates, setTemplates] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editForm, setEditForm] = useState({
    ...EMPTY_FORM,
    changeSummary: "",
  });
  const [selected, setSelected] = useState(null);
  const [versions, setVersions] = useState([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [expandedVersion, setExpandedVersion] = useState(null);
  const [vars, setVars] = useState({});
  const [previewText, setPreviewText] = useState("");
  const [file, setFile] = useState(null);
  const [minDelay, setMinDelay] = useState(3);
  const [maxDelay, setMaxDelay] = useState(8);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("");

  // Categories are whatever the existing templates use — there is no separate
  // list to manage, so the picker offers what is already in play and lets a new
  // one be typed rather than forcing a free-text field on every template.
  const categoryOptions = useMemo(() => {
    const names = new Set();
    for (const template of templates) {
      const name = String(template.category ?? "").trim();
      if (name) names.add(name);
    }
    names.add("general");
    return [...names]
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ value: name, label: name }));
  }, [templates]);

  const visibleTemplates = useMemo(() => {
    if (!categoryFilter) return templates;
    return templates.filter(
      (template) => (template.category || "general") === categoryFilter,
    );
  }, [templates, categoryFilter]);

  const load = useCallback(async () => {
    try {
      const data = await apiJson("/templates");
      setTemplates(data.templates || []);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const detectedVars = useMemo(() => detectVariables(form.text), [form.text]);
  const editDetectedVars = useMemo(
    () => detectVariables(editForm.text),
    [editForm.text],
  );

  async function createTemplate(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await api("/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          variables: detectedVars.map((name) => ({ name, label: name })),
        }),
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      createModal.current?.close();
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  /**
   * Save an edit. The server snapshots the previous content as a version, so
   * campaigns already built from this template keep sending what they were
   * queued with.
   */
  async function saveEdit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await api(`/templates/${selected.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...editForm,
          variables: editDetectedVars.map((name) => ({
            name,
            label:
              selected.variables?.find((v) => v.name === name)?.label || name,
            defaultValue:
              selected.variables?.find((v) => v.name === name)?.defaultValue ||
              "",
          })),
        }),
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      editModal.current?.close();
      setNotice(result.message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const loadVersions = useCallback(async (templateId) => {
    setLoadingVersions(true);
    try {
      const data = await apiJson(`/templates/${templateId}/versions`);
      setVersions(data.versions || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingVersions(false);
    }
  }, []);

  async function restoreVersion(version) {
    const accepted = await confirm({
      title: t("templates.restoreTitle", { version }),
      message: t("templates.restoreBody", { version }),
      confirmLabel: t("templates.restoreConfirm", { version }),
    });
    if (!accepted) return;

    const templateId = selected.id;
    try {
      const response = await api(
        `/templates/${templateId}/versions/${version}/restore`,
        { method: "POST" },
      );
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setNotice(result.message);
      setSelected(result.data.template);
      await Promise.all([load(), loadVersions(templateId)]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function runPreview() {
    try {
      const response = await api(`/templates/${selected.id}/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variables: vars }),
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setPreviewText(result.data.preview);
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(template) {
    const accepted = await confirm({
      title: t("templates.archiveTitle"),
      message: t("templates.archiveBody"),
      confirmLabel: t("templates.archiveConfirm"),
      tone: "danger",
    });
    if (!accepted) return;
    const id = template.id;
    try {
      const response = await api(`/templates/${id}`, { method: "DELETE" });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setTemplates((current) => current.filter((entry) => entry.id !== id));
    } catch (err) {
      setError(err.message);
    }
  }

  async function sendBulk(event) {
    event.preventDefault();
    if (!file) {
      setError(t("templates.selectFile"));
      return;
    }
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append("excel", file);
      formData.append("delayMinSeconds", minDelay);
      formData.append("delayMaxSeconds", maxDelay);
      const response = await api(`/templates/${selected.id}/bulk-send`, {
        method: "POST",
        body: formData,
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      bulkModal.current?.close();
      navigate("/campaign");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function openPreview(template) {
    setSelected(template);
    setPreviewText(template.text || "");
    setVars({});
    previewModal.current?.showModal();
  }

  function openEdit(template) {
    setSelected(template);
    setEditForm({
      name: template.name || "",
      text: template.text || "",
      messageType: template.messageType || "text",
      caption: template.caption || "",
      category: template.category || "general",
      description: template.description || "",
      changeSummary: "",
    });
    setError(null);
    editModal.current?.showModal();
  }

  function openHistory(template) {
    setSelected(template);
    setVersions([]);
    setExpandedVersion(null);
    historyModal.current?.showModal();
    loadVersions(template.id);
  }

  function openBulk(template) {
    setSelected(template);
    setFile(null);
    bulkModal.current?.showModal();
  }

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-8 gap-4">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-file-lines text-primary" />
              {t("nav.templates")}
            </h1>
            <p className="text-base-content/60 mt-1">
              {t("templates.subtitle")}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary gap-2 w-full sm:w-auto"
            onClick={() => {
              setForm(EMPTY_FORM);
              setError(null);
              createModal.current?.showModal();
            }}
          >
            <i className="fa-solid fa-plus" />
            {t("quickTemplates.newTemplate")}
          </button>
        </div>

        {error && (
          <div className="alert alert-error mb-4">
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

        {notice && (
          <div className="alert alert-success mb-4">
            <i className="fa-solid fa-circle-check" />
            <span>{notice}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setNotice(null)}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        )}

        {/* Chips rather than a select: the set is small and the counts are the
            useful part — an operator scanning for "which categories exist and
            how full are they" reads them at a glance instead of opening a
            dropdown to find out. */}
        {categoryOptions.length > 1 && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`btn btn-xs ${categoryFilter === "" ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setCategoryFilter("")}
            >
              {t("templates.allCategories")}
              <span className="badge badge-xs">
                {formatCount(templates.length)}
              </span>
            </button>
            {categoryOptions.map((option) => {
              const count = templates.filter(
                (template) => (template.category || "general") === option.value,
              ).length;
              return (
                <button
                  key={option.value}
                  type="button"
                  className={`btn btn-xs ${categoryFilter === option.value ? "btn-primary" : "btn-ghost"}`}
                  onClick={() =>
                    setCategoryFilter(
                      categoryFilter === option.value ? "" : option.value,
                    )
                  }
                >
                  {option.label}
                  <span className="badge badge-xs">{formatCount(count)}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
          {visibleTemplates.length === 0 && (
            <div className="col-span-full text-center py-16 text-base-content/40">
              <i className="fa-solid fa-file-circle-plus text-5xl mb-3 block" />
              {categoryFilter
                ? t("templates.emptyCategory", { category: categoryFilter })
                : t("templates.empty")}
            </div>
          )}
          {visibleTemplates.map((template) => (
            <div
              key={template.id}
              className="card bg-base-100 border border-base-200 shadow hover:shadow-md"
            >
              <div className="card-body p-4">
                <div className="flex justify-between gap-2">
                  <h3 className="font-semibold text-sm truncate">
                    {template.name}
                  </h3>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      className="badge badge-sm badge-primary badge-outline gap-1 font-mono"
                      title={t("templates.versionTooltip", {
                        version: template.version,
                      })}
                      onClick={() => openHistory(template)}
                    >
                      <i className="fa-solid fa-code-branch text-[0.6rem]" />
                      {t("templates.versionShort", {
                        version: formatCount(template.version),
                      })}
                    </button>
                    <span className="badge badge-sm badge-ghost">
                      {t(`messageType.${template.messageType || "text"}`, {
                        defaultValue: template.messageType || "text",
                      })}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-base-content/60 line-clamp-3 mt-1">
                  {template.text || t("templates.noText")}
                </p>
                <div className="flex flex-wrap gap-1 mt-2">
                  {(template.variables || []).map((variable) => (
                    <span
                      key={variable.name}
                      className="badge badge-xs badge-primary badge-outline"
                    >{`{{ ${variable.name} }}`}</span>
                  ))}
                </div>
                <p className="mt-2 text-[0.7rem] text-base-content/50">
                  {template.updatedBy
                    ? t("templates.updatedBy", {
                        when: formatDateTime(template.updatedAt),
                        who: template.updatedBy,
                      })
                    : t("templates.updated", {
                        when: formatDateTime(template.updatedAt),
                      })}
                </p>
                <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-base-200">
                  <button
                    type="button"
                    className="btn btn-xs btn-primary gap-1"
                    onClick={() => openEdit(template)}
                  >
                    <i className="fa-solid fa-pen" />
                    {t("common.edit")}
                  </button>
                  {/* History sat behind the overflow menu, which made the
                      versioning invisible unless you went looking for it. */}
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost gap-1"
                    onClick={() => openHistory(template)}
                  >
                    <i className="fa-solid fa-clock-rotate-left" />
                    {t("templates.history")}
                  </button>
                  <div className="ms-auto">
                    <ActionMenu
                      label={t("templates.moreActions", {
                        name: template.name,
                      })}
                      buttonClassName="btn btn-xs btn-ghost btn-square"
                      menuClassName="w-44"
                    >
                      <li>
                        <button
                          type="button"
                          className="gap-2"
                          onClick={() => openBulk(template)}
                        >
                          <i className="fa-solid fa-paper-plane text-success" />
                          {t("templates.bulkSend")}
                        </button>
                      </li>
                      <li>
                        <button
                          type="button"
                          className="gap-2"
                          onClick={() => openPreview(template)}
                        >
                          <i className="fa-solid fa-eye" />
                          {t("editor.preview")}
                        </button>
                      </li>
                      <li>
                        <button
                          type="button"
                          className="gap-2 text-error"
                          onClick={() => remove(template)}
                        >
                          <i className="fa-solid fa-box-archive" />
                          {t("templates.archive")}
                        </button>
                      </li>
                    </ActionMenu>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        <dialog
          ref={createModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <form onSubmit={createTemplate}>
              <h3 className="font-bold text-lg mb-4">
                {t("quickTemplates.newTemplate")}
              </h3>
              <input
                className="input  w-full mb-3"
                placeholder={t("common.name")}
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
                required
              />
              <MarkdownEditor
                value={form.text}
                onChange={(value) => setForm({ ...form, text: value })}
                label={t("templates.messageText")}
                rows={5}
                platform="whatsapp"
                placeholder={t("templates.messageTextPlaceholder")}
              />
              {detectedVars.length > 0 && (
                <p className="text-xs text-primary mt-1">
                  {t("templates.detectedVariables")}{" "}
                  {detectedVars.map((v) => `{{ ${v} }}`).join(" ")}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                <select
                  className="select "
                  value={form.messageType}
                  onChange={(event) =>
                    setForm({ ...form, messageType: event.target.value })
                  }
                >
                  {MESSAGE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`messageType.${type}`, { defaultValue: type })}
                    </option>
                  ))}
                </select>
                <SearchableSelect
                  options={categoryOptions}
                  value={form.category}
                  allowCreate
                  placeholder={t("templates.category")}
                  onChange={(category) => setForm({ ...form, category })}
                />
              </div>
              {form.messageType !== "text" && (
                <div className="mt-3">
                  <MarkdownEditor
                    value={form.caption}
                    onChange={(value) => setForm({ ...form, caption: value })}
                    label={t("quickTemplates.caption")}
                    rows={3}
                    platform="whatsapp"
                    placeholder={t("quickTemplates.caption")}
                  />
                </div>
              )}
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
                  disabled={busy}
                >
                  {busy && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  {t("common.create")}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop
            modalRef={createModal}
            label={t("quickTemplates.closeForm")}
          />
        </dialog>

        <dialog ref={editModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box max-w-2xl">
            <form onSubmit={saveEdit}>
              <h3 className="font-bold text-lg">
                {t("templates.editTitle", { name: selected?.name })}
              </h3>
              <p className="text-xs text-base-content/60 mb-4">
                {t("templates.editHint", { version: selected?.version })}
              </p>
              <input
                className="input w-full mb-3"
                placeholder={t("common.name")}
                value={editForm.name}
                onChange={(event) =>
                  setEditForm({ ...editForm, name: event.target.value })
                }
                required
              />
              <MarkdownEditor
                value={editForm.text}
                onChange={(value) => setEditForm({ ...editForm, text: value })}
                label={t("templates.messageText")}
                rows={7}
                platform="whatsapp"
                placeholder={t("templates.messageTextPlaceholder")}
              />
              {editDetectedVars.length > 0 && (
                <p className="text-xs text-primary mt-1">
                  {t("templates.detectedVariables")}{" "}
                  {editDetectedVars.map((v) => `{{ ${v} }}`).join(" ")}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                <select
                  className="select"
                  value={editForm.messageType}
                  onChange={(event) =>
                    setEditForm({
                      ...editForm,
                      messageType: event.target.value,
                    })
                  }
                >
                  {MESSAGE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`messageType.${type}`, { defaultValue: type })}
                    </option>
                  ))}
                </select>
                <SearchableSelect
                  options={categoryOptions}
                  value={editForm.category}
                  allowCreate
                  placeholder={t("templates.category")}
                  onChange={(category) =>
                    setEditForm({ ...editForm, category })
                  }
                />
              </div>
              {editForm.messageType !== "text" && (
                <div className="mt-3">
                  <MarkdownEditor
                    value={editForm.caption}
                    onChange={(value) =>
                      setEditForm({ ...editForm, caption: value })
                    }
                    label={t("quickTemplates.caption")}
                    rows={3}
                    platform="whatsapp"
                    placeholder={t("quickTemplates.caption")}
                  />
                </div>
              )}
              <input
                className="input w-full mt-3"
                placeholder={t("templates.changeSummaryPlaceholder")}
                value={editForm.changeSummary}
                onChange={(event) =>
                  setEditForm({
                    ...editForm,
                    changeSummary: event.target.value,
                  })
                }
              />
              <div className="modal-action">
                <button
                  type="button"
                  className="btn btn-ghost gap-2"
                  onClick={() => {
                    editModal.current?.close();
                    openHistory(selected);
                  }}
                >
                  <i className="fa-solid fa-clock-rotate-left" />
                  {t("templates.history")}
                </button>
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
                  disabled={busy}
                >
                  {busy && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  {t("common.saveChanges")}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop
            modalRef={editModal}
            label={t("templates.closeEdit")}
          />
        </dialog>

        <dialog
          ref={historyModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box max-w-3xl">
            <h3 className="font-bold text-lg">
              {t("templates.historyTitle", { name: selected?.name })}
            </h3>
            <p className="text-xs text-base-content/60 mb-4">
              {t("templates.historyHint")}
            </p>

            {loadingVersions ? (
              <div className="py-10 text-center">
                <span className="loading loading-spinner loading-lg" />
              </div>
            ) : versions.length === 0 ? (
              <p className="py-8 text-center text-base-content/50">
                {t("templates.noHistory")}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {versions.map((version) => {
                  const meta =
                    CHANGE_TYPE_META[version.changeType] ||
                    CHANGE_TYPE_META.update;
                  const isCurrent = version.version === selected?.version;
                  const isExpanded = expandedVersion === version.version;
                  return (
                    <li
                      key={version.version}
                      className="rounded-box border border-base-200 p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="badge badge-sm">
                          {t("templates.versionShort", {
                            version: formatCount(version.version),
                          })}
                        </span>
                        <span className={`badge badge-sm ${meta.tone} gap-1`}>
                          <i className={`fa-solid ${meta.icon}`} />
                          {t(meta.key)}
                        </span>
                        {isCurrent && (
                          <span className="badge badge-sm badge-primary">
                            {t("templates.current")}
                          </span>
                        )}
                        <span className="text-xs text-base-content/60">
                          {formatDateTime(version.createdAt)}
                          {version.createdBy ? ` · ${version.createdBy}` : ""}
                        </span>
                        <div className="ms-auto flex gap-1">
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost"
                            onClick={() =>
                              setExpandedVersion(
                                isExpanded ? null : version.version,
                              )
                            }
                          >
                            {isExpanded
                              ? t("templates.hide")
                              : t("templates.view")}
                          </button>
                          {!isCurrent && (
                            <button
                              type="button"
                              className="btn btn-xs btn-outline"
                              onClick={() => restoreVersion(version.version)}
                            >
                              {t("templates.restore")}
                            </button>
                          )}
                        </div>
                      </div>
                      {version.changeSummary && (
                        <p className="mt-1 text-xs text-base-content/70">
                          {version.changeSummary}
                        </p>
                      )}
                      {version.changedFields?.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {version.changedFields.map((field) => (
                            <span
                              key={field}
                              className="badge badge-xs badge-outline"
                            >
                              {field}
                            </span>
                          ))}
                        </div>
                      )}
                      {isExpanded && (
                        <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-box bg-base-200 p-3 text-xs">
                          {version.text || t("templates.noText")}
                        </pre>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="modal-action">
              <button
                type="button"
                className="btn"
                onClick={() => historyModal.current?.close()}
              >
                {t("common.close")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={historyModal}
            label={t("templates.closeHistory")}
          />
        </dialog>

        <dialog
          ref={previewModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <h3 className="font-bold text-lg mb-4">
              {t("templates.previewTitle", { name: selected?.name })}
            </h3>
            {(selected?.variables || []).map((variable) => (
              <input
                key={variable.name}
                className="input  input-sm w-full mb-2"
                placeholder={variable.label || variable.name}
                value={vars[variable.name] || ""}
                onChange={(event) =>
                  setVars((current) => ({
                    ...current,
                    [variable.name]: event.target.value,
                  }))
                }
              />
            ))}
            {selected?.variables?.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={runPreview}
              >
                {t("templates.apply")}
              </button>
            )}
            <div className="bg-base-200 rounded-xl p-4 text-sm whitespace-pre-wrap min-h-[80px] mt-4">
              {previewText}
            </div>
            <div className="modal-action">
              <button
                type="button"
                className="btn"
                onClick={() => previewModal.current?.close()}
              >
                {t("common.close")}
              </button>
            </div>
          </div>
          <ModalBackdrop
            modalRef={previewModal}
            label={t("templates.closePreview")}
          />
        </dialog>

        <dialog ref={bulkModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box">
            <form onSubmit={sendBulk}>
              <h3 className="font-bold text-lg mb-1">
                {t("templates.bulkTitle", { name: selected?.name })}
              </h3>
              <p className="mb-4 text-xs text-base-content/60">
                {t("templates.bulkPinned", { version: selected?.version })}
              </p>
              <div className="alert alert-info mb-4 text-sm">
                <i className="fa-solid fa-circle-info" />
                <span>
                  {t("templates.bulkFormatBefore")} <code>phone</code>{" "}
                  {t("common.or")} <code>phone_number</code>{" "}
                  {t("templates.bulkFormatAfter")}
                </span>
              </div>
              <input
                type="file"
                accept=".xlsx,.csv"
                className="file-input file- w-full"
                onChange={(event) => setFile(event.target.files[0])}
                required
              />
              <div className="my-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="form-control">
                  <label htmlFor="min-delay-s" className="label py-0">
                    <span className=" text-xs">{t("templates.minDelay")}</span>
                  </label>
                  <input
                    id="min-delay-s"
                    type="number"
                    min="0"
                    className="input "
                    value={minDelay}
                    onChange={(event) => setMinDelay(event.target.value)}
                  />
                </div>
                <div className="form-control">
                  <label htmlFor="max-delay-s" className="label py-0">
                    <span className=" text-xs">{t("templates.maxDelay")}</span>
                  </label>
                  <input
                    id="max-delay-s"
                    type="number"
                    min="0"
                    className="input "
                    value={maxDelay}
                    onChange={(event) => setMaxDelay(event.target.value)}
                  />
                </div>
              </div>
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => bulkModal.current?.close()}
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  className="btn btn-success"
                  disabled={busy}
                >
                  {busy && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  {t("templates.send")}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop
            modalRef={bulkModal}
            label={t("templates.closeBulk")}
          />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
