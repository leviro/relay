import { useCallback, useEffect, useRef, useState } from "react";
import ActionMenu from "../components/ActionMenu.jsx";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import { api } from "../lib/api.js";
import { formatDate } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * The format lists are file-type names, not prose — only the "Supports:" lead
 * is translated, via `quickTemplates.supports`.
 */
const mediaFormats = {
  image: "JPG, PNG, GIF, WebP",
  video: "MP4, WebM, QuickTime",
  audio: "MP3, WAV, OGG, M4A",
  document: "PDF, Word, Excel, Text",
};

const mediaAccept = {
  image: "image/*",
  video: "video/*",
  audio: "audio/*",
  document: ".pdf,.doc,.docx,.xls,.xlsx,.txt",
};

const VARIABLE_LABEL_KEYS = {
  name: "variable.name",
  phone: "variable.phone",
  email: "variable.email",
  custom: "variable.custom",
};

const typeIcons = {
  text: "fa-message",
  image: "fa-image",
  video: "fa-video",
  audio: "fa-music",
  document: "fa-file-alt",
};

export default function Templates() {
  const { t } = useTranslation();
  const modal = useRef(null);
  const { confirm } = useAppDialog();
  const content = useRef(null);
  const [templates, setTemplates] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [type, setType] = useState("text");
  const [body, setBody] = useState("");
  const [media, setMedia] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api("/api/simple-templates", {
        headers: { Accept: "application/json" },
      });
      const data = await response.json();
      if (!data.success)
        throw new Error(data.error || t("quickTemplates.loadFailed"));
      setTemplates(data.data.templates || []);
    } catch (loadError) {
      setError(loadError.message || t("quickTemplates.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  function openTemplateModal() {
    setTitle("");
    setType("text");
    setBody("");
    setMedia(null);
    modal.current?.showModal();
  }

  function insertVariable(variable) {
    const textarea = content.current;
    if (!textarea) return;
    const cursor = textarea.selectionStart;
    const variableText = `{{${variable}}}`;
    const nextBody = `${body.slice(0, cursor)}${variableText}${body.slice(cursor)}`;
    setBody(nextBody);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(
        cursor + variableText.length,
        cursor + variableText.length,
      );
    });
  }

  async function createTemplate(event) {
    event.preventDefault();
    if (!body.trim()) {
      setError(t("quickTemplates.contentRequired"));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("title", title);
      formData.append("type", type);
      formData.append("content", body);
      if (media) formData.append("media", media);
      const response = await api("/api/simple-templates", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: formData,
      });
      const data = await response.json();
      if (!data.success)
        throw new Error(data.error || t("quickTemplates.saveFailed"));
      modal.current?.close();
      await loadTemplates();
    } catch (saveError) {
      setError(saveError.message || t("quickTemplates.saveFailed"));
    } finally {
      setSubmitting(false);
    }
  }

  async function deleteTemplate(id) {
    const accepted = await confirm({
      title: t("quickTemplates.deleteTitle"),
      message: t("quickTemplates.deleteBody"),
      confirmLabel: t("quickTemplates.deleteConfirm"),
      tone: "danger",
    });
    if (!accepted) return;
    setError(null);
    try {
      const response = await api(`/api/simple-templates/${id}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (!data.success)
        throw new Error(data.error || t("quickTemplates.deleteFailed"));
      setTemplates((current) =>
        current.filter((template) => template.id !== id),
      );
    } catch (deleteError) {
      setError(deleteError.message || t("quickTemplates.deleteFailed"));
    }
  }

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-file-lines text-primary" />
              {t("quickTemplates.title")}
            </h1>
            <p className="text-base-content/70 mt-1">
              {t("quickTemplates.subtitle")}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary w-full gap-2 sm:w-auto"
            onClick={openTemplateModal}
          >
            <i className="fa-solid fa-plus" />
            {t("quickTemplates.newTemplate")}
          </button>
        </div>
        {error && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {!loading && templates.length === 0 && (
            <div className="col-span-full text-center py-12 bg-base-100 rounded-xl shadow-sm border border-base-300 animate-fade-in-up">
              <i className="fa-solid fa-file-circle-plus text-6xl text-base-content/20 mb-4" />
              <h3 className="text-lg font-bold">{t("quickTemplates.empty")}</h3>
              <p className="text-base-content/60 mt-2">
                {t("quickTemplates.emptyHint")}
              </p>
              <button
                type="button"
                className="btn btn-primary mt-4 gap-2"
                onClick={openTemplateModal}
              >
                <i className="fa-solid fa-plus" />
                {t("quickTemplates.createTemplate")}
              </button>
            </div>
          )}
          {templates.map((template, index) => (
            <div
              key={template.id}
              className="card bg-base-100 shadow-xl hover:shadow-2xl transition-all duration-300 border border-base-200 card-hover animate-fade-in-up"
              style={{ animationDelay: `${index * 0.05}s` }}
            >
              <div className="card-body">
                <div className="flex justify-between items-start">
                  <div className="badge badge-outline gap-1">
                    <i
                      className={`fa-solid ${typeIcons[template.type] || "fa-file"}`}
                    />
                    {t(`messageType.${template.type}`, {
                      defaultValue: template.type,
                    })}
                  </div>
                  <ActionMenu
                    label={t("quickTemplates.rowActions", {
                      title: template.title,
                    })}
                    buttonClassName="btn btn-ghost btn-xs btn-circle"
                    menuClassName="w-40"
                  >
                    <li>
                      <button
                        type="button"
                        className="text-error gap-2"
                        onClick={() => deleteTemplate(template.id)}
                      >
                        <i className="fa-solid fa-trash" />
                        {t("common.delete")}
                      </button>
                    </li>
                  </ActionMenu>
                </div>
                <h2 className="card-title mt-2">{template.title}</h2>
                <p className="text-base-content/70 line-clamp-3 text-sm flex-grow bg-base-200 p-3 rounded-lg mt-2 font-mono">
                  {template.content}
                </p>
                <div className="card-actions justify-between items-center mt-4">
                  <span className="text-xs text-base-content/50">
                    <i className="fa-regular fa-clock me-1" />
                    {formatDate(template.created_at)}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline gap-2"
                    onClick={() =>
                      navigator.clipboard.writeText(template.content)
                    }
                  >
                    <i className="fa-regular fa-copy" />
                    {t("quickTemplates.copy")}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        <dialog ref={modal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box w-11/12 max-w-2xl">
            <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
              <i className="fa-solid fa-file-circle-plus text-primary" />
              {t("quickTemplates.createNew")}
            </h3>
            <form className="space-y-4" onSubmit={createTemplate}>
              <div className="form-control">
                <label htmlFor="field-3" className="label">
                  <span className=" flex items-center gap-2">
                    <i className="fa-solid fa-heading text-base-content/50" />
                    {t("gallery.titleField")}
                  </span>
                </label>
                <input
                  autoComplete="off"
                  id="field-3"
                  type="text"
                  className="input  w-full"
                  placeholder={t("quickTemplates.titlePlaceholder")}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  required
                />
              </div>
              <div className="form-control">
                <label htmlFor="field-2" className="label">
                  <span className=" flex items-center gap-2">
                    <i className="fa-solid fa-tag text-base-content/50" />
                    {t("quickTemplates.messageType")}
                  </span>
                </label>
                <select
                  id="field-2"
                  className="select  w-full"
                  value={type}
                  onChange={(event) => setType(event.target.value)}
                >
                  <option value="text">{t("messageType.text")}</option>
                  <option value="image">{t("messageType.image")}</option>
                  <option value="video">{t("messageType.video")}</option>
                  <option value="audio">{t("messageType.audio")}</option>
                  <option value="document">{t("messageType.document")}</option>
                </select>
              </div>
              {type !== "text" && (
                <div className="form-control">
                  <label htmlFor="field" className="label">
                    <span className=" flex items-center gap-2">
                      <i className="fa-solid fa-cloud-arrow-up text-base-content/50" />
                      {t("quickTemplates.mediaFile")}
                    </span>
                  </label>
                  <input
                    id="field"
                    type="file"
                    className="file-input file- w-full"
                    accept={mediaAccept[type]}
                    onChange={(event) =>
                      setMedia(event.target.files?.[0] || null)
                    }
                  />
                  <div className="label">
                    <span className="text-sm opacity-70">
                      {t("quickTemplates.supports", {
                        formats: mediaFormats[type],
                      })}
                    </span>
                  </div>
                </div>
              )}
              <div className="form-control">
                <div className="flex items-center justify-end gap-2 mb-1">
                  <ActionMenu
                    label={t("quickTemplates.insertVariable")}
                    icon="fa-code"
                    buttonClassName="btn btn-xs btn-ghost gap-1 font-normal text-primary"
                    menuClassName="w-52"
                  >
                    {["name", "phone", "email", "custom"].map((variable) => (
                      <li key={variable}>
                        <button
                          type="button"
                          onClick={() => insertVariable(variable)}
                        >
                          {t(VARIABLE_LABEL_KEYS[variable])}
                        </button>
                      </li>
                    ))}
                  </ActionMenu>
                  <span
                    className="text-sm text-info tooltip"
                    data-tip={t("quickTemplates.variableHint")}
                  >
                    <i className="fa-solid fa-circle-question" />
                  </span>
                </div>
                <MarkdownEditor
                  ref={content}
                  value={body}
                  onChange={setBody}
                  label={
                    type === "text"
                      ? t("quickTemplates.content")
                      : t("quickTemplates.caption")
                  }
                  rows={7}
                  platform="whatsapp"
                  placeholder={
                    type === "text"
                      ? t("quickTemplates.contentPlaceholder")
                      : t("quickTemplates.captionPlaceholder")
                  }
                />
              </div>
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => modal.current?.close()}
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary gap-2"
                  disabled={submitting}
                >
                  {submitting ? (
                    <span className="loading loading-spinner loading-sm" />
                  ) : (
                    <>
                      <i className="fa-solid fa-check" />
                      {t("quickTemplates.saveTemplate")}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop
            modalRef={modal}
            label={t("quickTemplates.closeForm")}
          />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
