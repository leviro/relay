import { useCallback, useEffect, useRef, useState } from "react";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import { api } from "../lib/api.js";

const mediaHelp = {
  image: "Supports: JPG, PNG, GIF, WebP",
  video: "Supports: MP4, WebM, QuickTime",
  audio: "Supports: MP3, WAV, OGG, M4A",
  document: "Supports: PDF, Word, Excel, Text",
};

const mediaAccept = {
  image: "image/*",
  video: "video/*",
  audio: "audio/*",
  document: ".pdf,.doc,.docx,.xls,.xlsx,.txt",
};

const typeIcons = {
  text: "fa-message",
  image: "fa-image",
  video: "fa-video",
  audio: "fa-music",
  document: "fa-file-alt",
};

export default function Templates() {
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
  const [menuId, setMenuId] = useState(null);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api("/api/simple-templates", {
        headers: { Accept: "application/json" },
      });
      const data = await response.json();
      if (!data.success)
        throw new Error(data.error || "Failed to load templates");
      setTemplates(data.data.templates || []);
    } catch (loadError) {
      setError(loadError.message || "Failed to load templates");
    } finally {
      setLoading(false);
    }
  }, []);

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
        throw new Error(data.error || "Failed to save template");
      modal.current?.close();
      await loadTemplates();
    } catch (saveError) {
      setError(saveError.message || "Failed to save template");
    } finally {
      setSubmitting(false);
    }
  }

  async function deleteTemplate(id) {
    const accepted = await confirm({
      title: "Delete template?",
      message: "This saved template will be permanently deleted.",
      confirmLabel: "Delete template",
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
        throw new Error(data.error || "Failed to delete template");
      setTemplates((current) =>
        current.filter((template) => template.id !== id),
      );
    } catch (deleteError) {
      setError(deleteError.message || "Failed to delete template");
    }
  }

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-file-lines text-primary" />
              Message Templates
            </h1>
            <p className="text-base-content/70 mt-1">
              Save frequent messages for quick access.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary w-full gap-2 sm:w-auto"
            onClick={openTemplateModal}
          >
            <i className="fa-solid fa-plus" />
            New Template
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
              <h3 className="text-lg font-bold">No templates yet</h3>
              <p className="text-base-content/60 mt-2">
                Create your first template to get started.
              </p>
              <button
                type="button"
                className="btn btn-primary mt-4 gap-2"
                onClick={openTemplateModal}
              >
                <i className="fa-solid fa-plus" />
                Create Template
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
                    {template.type}
                  </div>
                  <div
                    className={`dropdown dropdown-end${menuId === template.id ? " dropdown-open" : ""}`}
                  >
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs btn-circle"
                      onClick={() =>
                        setMenuId((current) =>
                          current === template.id ? null : template.id,
                        )
                      }
                    >
                      <i className="fa-solid fa-ellipsis-vertical" />
                    </button>
                    <ul className="dropdown-content z-10 menu p-2 shadow-lg bg-base-100 rounded-box w-40 border border-base-200">
                      <li>
                        <button
                          type="button"
                          className="text-error gap-2"
                          onClick={() => deleteTemplate(template.id)}
                        >
                          <i className="fa-solid fa-trash" />
                          Delete
                        </button>
                      </li>
                    </ul>
                  </div>
                </div>
                <h2 className="card-title mt-2">{template.title}</h2>
                <p className="text-base-content/70 line-clamp-3 text-sm flex-grow bg-base-200 p-3 rounded-lg mt-2 font-mono">
                  {template.content}
                </p>
                <div className="card-actions justify-between items-center mt-4">
                  <span className="text-xs text-base-content/50">
                    <i className="fa-regular fa-clock mr-1" />
                    {new Date(template.created_at).toLocaleDateString()}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline gap-2"
                    onClick={() =>
                      navigator.clipboard.writeText(template.content)
                    }
                  >
                    <i className="fa-regular fa-copy" />
                    Copy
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
              Create New Template
            </h3>
            <form className="space-y-4" onSubmit={createTemplate}>
              <div className="form-control">
                <label htmlFor="field-3" className="label">
                  <span className=" flex items-center gap-2">
                    <i className="fa-solid fa-heading text-base-content/50" />
                    Title
                  </span>
                </label>
                <input
                  id="field-3"
                  type="text"
                  className="input  w-full"
                  placeholder="e.g. Welcome Message"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  required
                />
              </div>
              <div className="form-control">
                <label htmlFor="field-2" className="label">
                  <span className=" flex items-center gap-2">
                    <i className="fa-solid fa-tag text-base-content/50" />
                    Message Type
                  </span>
                </label>
                <select
                  id="field-2"
                  className="select  w-full"
                  value={type}
                  onChange={(event) => setType(event.target.value)}
                >
                  <option value="text">Text</option>
                  <option value="image">Image</option>
                  <option value="video">Video</option>
                  <option value="audio">Audio</option>
                  <option value="document">Document</option>
                </select>
              </div>
              {type !== "text" && (
                <div className="form-control">
                  <label htmlFor="field" className="label">
                    <span className=" flex items-center gap-2">
                      <i className="fa-solid fa-cloud-arrow-up text-base-content/50" />
                      Media File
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
                      {mediaHelp[type]}
                    </span>
                  </div>
                </div>
              )}
              <div className="form-control">
                <label className="label">
                  <span className=" flex items-center gap-2">
                    <i className="fa-solid fa-align-left text-base-content/50" />
                    {type === "text" ? "Content" : "Caption"}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="dropdown dropdown-end">
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost gap-1 font-normal text-primary"
                      >
                        <i className="fa-solid fa-code" /> Insert Variable
                      </button>
                      <ul className="dropdown-content z-[1] menu p-2 shadow bg-base-100 rounded-box w-52 border border-base-200">
                        <li>
                          <button
                            type="button"
                            onClick={() => insertVariable("name")}
                          >
                            Name
                          </button>
                        </li>
                        <li>
                          <button
                            type="button"
                            onClick={() => insertVariable("phone")}
                          >
                            Phone Number
                          </button>
                        </li>
                        <li>
                          <button
                            type="button"
                            onClick={() => insertVariable("email")}
                          >
                            Email
                          </button>
                        </li>
                        <li>
                          <button
                            type="button"
                            onClick={() => insertVariable("custom")}
                          >
                            Custom...
                          </button>
                        </li>
                      </ul>
                    </span>
                    <span
                      className="text-sm text-info tooltip"
                      data-tip="Use {{variable}} for dynamic content. Click 'Insert Variable' to add."
                    >
                      <i className="fa-solid fa-circle-question" />
                    </span>
                  </span>
                </label>
                <textarea
                  ref={content}
                  className="textarea  h-40 text-sm leading-relaxed font-mono"
                  placeholder={
                    type === "text"
                      ? "Type your message... e.g. Hello {{name}}, your order is ready!"
                      : "Add a caption for the media..."
                  }
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  required
                />
              </div>
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => modal.current?.close()}
                >
                  Cancel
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
                      Save Template
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop modalRef={modal} label="Close template form" />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
