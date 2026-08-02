import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import { api, apiJson } from "../lib/api.js";

const EMPTY_FORM = {
  name: "",
  text: "",
  messageType: "text",
  caption: "",
  category: "general",
};
const MESSAGE_TYPES = ["text", "image", "video", "document"];

export default function TemplatesV2() {
  const createModal = useRef(null);
  const previewModal = useRef(null);
  const bulkModal = useRef(null);
  const navigate = useNavigate();
  const { confirm } = useAppDialog();

  const [templates, setTemplates] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [selected, setSelected] = useState(null);
  const [vars, setVars] = useState({});
  const [previewText, setPreviewText] = useState("");
  const [file, setFile] = useState(null);
  const [minDelay, setMinDelay] = useState(3);
  const [maxDelay, setMaxDelay] = useState(8);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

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

  const detectedVars = [
    ...new Set(
      (form.text.match(/\{\{([a-zA-Z0-9_]+)\}\}/g) || []).map((v) =>
        v.slice(2, -2),
      ),
    ),
  ];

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

  async function runPreview() {
    try {
      const response = await api(`/templates/${selected._id}/preview`, {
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

  async function remove(id) {
    const accepted = await confirm({
      title: "Delete template?",
      message: "This template will be permanently deleted.",
      confirmLabel: "Delete template",
      tone: "danger",
    });
    if (!accepted) return;
    try {
      const response = await api(`/templates/${id}`, { method: "DELETE" });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setTemplates((current) =>
        current.filter((template) => template._id !== id),
      );
    } catch (err) {
      setError(err.message);
    }
  }

  async function sendBulk(event) {
    event.preventDefault();
    if (!file) {
      setError("Please select an Excel file");
      return;
    }
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append("excel", file);
      formData.append("delayMinSeconds", minDelay);
      formData.append("delayMaxSeconds", maxDelay);
      const response = await api(`/templates/${selected._id}/bulk-send`, {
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
              Templates
            </h1>
            <p className="text-base-content/60 mt-1">
              Reusable messages with dynamic variables and Excel bulk send.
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
            New Template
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

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
          {templates.length === 0 && (
            <div className="col-span-full text-center py-16 text-base-content/40">
              <i className="fa-solid fa-file-circle-plus text-5xl mb-3 block" />
              No templates yet. Create your first one!
            </div>
          )}
          {templates.map((template) => (
            <div
              key={template._id}
              className="card bg-base-100 border border-base-200 shadow hover:shadow-md"
            >
              <div className="card-body p-4">
                <div className="flex justify-between gap-2">
                  <h3 className="font-semibold text-sm truncate">
                    {template.name}
                  </h3>
                  <span className="badge badge-xs badge-ghost shrink-0">
                    {template.messageType || "text"}
                  </span>
                </div>
                <p className="text-xs text-base-content/60 line-clamp-3 mt-1">
                  {template.text || "(no text)"}
                </p>
                <div className="flex flex-wrap gap-1 mt-2">
                  {(template.variables || []).map((variable) => (
                    <span
                      key={variable.name}
                      className="badge badge-xs badge-primary badge-outline"
                    >{`{{ ${variable.name} }}`}</span>
                  ))}
                </div>
                <div className="flex gap-1 mt-3 pt-3 border-t border-base-200">
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost gap-1"
                    onClick={() => openPreview(template)}
                  >
                    <i className="fa-solid fa-eye" />
                    Preview
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-success gap-1"
                    onClick={() => openBulk(template)}
                  >
                    <i className="fa-solid fa-paper-plane" />
                    Bulk Send
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost text-error ml-auto"
                    onClick={() => remove(template._id)}
                  >
                    <i className="fa-solid fa-trash" />
                  </button>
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
              <h3 className="font-bold text-lg mb-4">New Template</h3>
              <input
                className="input  w-full mb-3"
                placeholder="Name"
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
                required
              />
              <textarea
                className="textarea  h-28 w-full"
                placeholder="Message text — use {{name}} for variables"
                value={form.text}
                onChange={(event) =>
                  setForm({ ...form, text: event.target.value })
                }
              />
              {detectedVars.length > 0 && (
                <p className="text-xs text-primary mt-1">
                  Detected variables:{" "}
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
                      {type}
                    </option>
                  ))}
                </select>
                <input
                  className="input "
                  placeholder="Category"
                  value={form.category}
                  onChange={(event) =>
                    setForm({ ...form, category: event.target.value })
                  }
                />
              </div>
              {form.messageType !== "text" && (
                <input
                  className="input  w-full mt-3"
                  placeholder="Caption"
                  value={form.caption}
                  onChange={(event) =>
                    setForm({ ...form, caption: event.target.value })
                  }
                />
              )}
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
                  disabled={busy}
                >
                  {busy && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  Create
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop modalRef={createModal} label="Close template form" />
        </dialog>

        <dialog
          ref={previewModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <h3 className="font-bold text-lg mb-4">
              Preview: {selected?.name}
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
                Apply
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
                Close
              </button>
            </div>
          </div>
          <ModalBackdrop modalRef={previewModal} label="Close preview" />
        </dialog>

        <dialog ref={bulkModal} className="modal modal-bottom sm:modal-middle">
          <div className="modal-box">
            <form onSubmit={sendBulk}>
              <h3 className="font-bold text-lg mb-4">
                Bulk Send: {selected?.name}
              </h3>
              <div className="alert alert-info mb-4 text-sm">
                <i className="fa-solid fa-circle-info" />
                <span>
                  Upload CSV or XLSX with a <code>phone</code> or{" "}
                  <code>phone_number</code> column (up to 1,000 rows).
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
                    <span className=" text-xs">Min delay (s)</span>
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
                    <span className=" text-xs">Max delay (s)</span>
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
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-success"
                  disabled={busy}
                >
                  {busy && (
                    <span className="loading loading-spinner loading-xs" />
                  )}
                  Send
                </button>
              </div>
            </form>
          </div>
          <ModalBackdrop modalRef={bulkModal} label="Close bulk send form" />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
