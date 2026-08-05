import { useCallback, useEffect, useRef, useState } from "react";
import ActionMenu from "../components/ActionMenu.jsx";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import ToastHost, { useToast } from "../components/Toast.jsx";
import { api, apiJson, isAbortError } from "../lib/api.js";
import { formatDateTime } from "../lib/date.js";

const MEDIA_FILTERS = [
  { key: "all", label: "All", icon: "fa-layer-group" },
  { key: "image", label: "Images", icon: "fa-image" },
  { key: "video", label: "Video", icon: "fa-video" },
  { key: "audio", label: "Audio", icon: "fa-music" },
  { key: "document", label: "Files", icon: "fa-file" },
];

const TYPE_ICONS = {
  image: "fa-image",
  video: "fa-video",
  audio: "fa-music",
  document: "fa-file",
};

const AREA_ICONS = {
  gallery: "fa-images",
  uploads: "fa-cloud-arrow-up",
  logs: "fa-file-lines",
  data: "fa-database",
};

/** Quota bar colour follows how close the gallery is to full. */
function quotaTone(percent) {
  if (percent >= 90) return "progress-error";
  if (percent >= 70) return "progress-warning";
  return "progress-primary";
}

export default function Gallery() {
  const uploadInput = useRef(null);
  const detailModal = useRef(null);
  const { confirm } = useAppDialog();
  const { toasts, notify, dismiss } = useToast();

  const [items, setItems] = useState([]);
  const [usage, setUsage] = useState(null);
  const [storage, setStorage] = useState(null);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedItem, setSelectedItem] = useState(null);
  const [editTitle, setEditTitle] = useState("");
  const [editTags, setEditTags] = useState("");
  const [limitMb, setLimitMb] = useState("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const searchTimer = useRef(null);

  const loadGallery = useCallback(
    async (signal) => {
      setLoading(true);
      try {
        const query = new URLSearchParams();
        if (filter !== "all") query.set("mediaType", filter);
        if (search) query.set("search", search);
        const data = await apiJson(`/gallery?${query}`, { signal });
        setItems(data.items || []);
        setUsage(data.usage || null);
        setError(null);
      } catch (loadError) {
        if (isAbortError(loadError)) return;
        setError(loadError.message);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [filter, search],
  );

  const loadStorage = useCallback(async () => {
    try {
      const data = await apiJson("/gallery/storage");
      setStorage(data);
      if (data?.gallery?.quotaBytes) {
        setLimitMb(String(Math.round(data.gallery.quotaBytes / (1024 * 1024))));
      }
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  // Debounced so typing in the search box doesn't fire a request per keystroke,
  // and aborted on cleanup: debouncing thins the requests but does not order
  // them, so without the abort a slow "ab" can land after a fast "abc" and
  // overwrite the newer results.
  useEffect(() => {
    const controller = new AbortController();
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(
      () => loadGallery(controller.signal),
      search ? 300 : 0,
    );
    return () => {
      clearTimeout(searchTimer.current);
      controller.abort();
    };
  }, [loadGallery, search]);

  useEffect(() => {
    loadStorage();
  }, [loadStorage]);

  async function handleUpload(event) {
    const files = [...(event.target.files || [])];
    if (files.length === 0) return;
    setUploading(true);
    try {
      const formData = new FormData();
      for (const file of files) formData.append("media", file);
      const response = await api("/gallery", {
        method: "POST",
        body: formData,
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);

      const deduped = (result.data.items || []).filter((i) => i.deduplicated);
      notify(
        deduped.length > 0
          ? `${result.message}. ${deduped.length} already existed and were reused.`
          : result.message,
        result.data.errors?.length > 0 ? "warning" : "success",
      );
      await Promise.all([loadGallery(), loadStorage()]);
    } catch (uploadError) {
      notify(uploadError.message || "Upload failed", "error");
    } finally {
      setUploading(false);
      // Reset so re-picking the same file fires a change event again.
      if (uploadInput.current) uploadInput.current.value = "";
    }
  }

  async function removeItem(item) {
    const accepted = await confirm({
      title: "Delete from gallery?",
      message: `"${item.title}" will be permanently removed. Messages already queued with it are unaffected.`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!accepted) return;
    try {
      const response = await api(`/gallery/${item.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      setUsage(result.data.usage);
      notify("Deleted from gallery", "success");
      await loadStorage();
    } catch (deleteError) {
      notify(deleteError.message, "error");
    }
  }

  async function saveDetails(event) {
    event.preventDefault();
    try {
      const response = await api(`/gallery/${selectedItem.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: editTitle, tags: editTags }),
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setItems((current) =>
        current.map((entry) =>
          entry.id === result.data.item.id ? result.data.item : entry,
        ),
      );
      detailModal.current?.close();
      notify("Gallery item updated", "success");
    } catch (saveError) {
      notify(saveError.message, "error");
    }
  }

  async function saveLimit(event) {
    event.preventDefault();
    try {
      const response = await api("/gallery/storage/limit", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxGalleryMb: Number(limitMb) }),
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setUsage(result.data.usage);
      notify(result.message, "success");
      await loadStorage();
    } catch (limitError) {
      notify(limitError.message, "error");
    }
  }

  async function reclaimSpace() {
    const accepted = await confirm({
      title: "Reclaim orphaned uploads?",
      message:
        "Deletes uploaded media that no queued message, campaign, template or " +
        "gallery item refers to and that is more than six hours old. Nothing " +
        "in use is touched.",
      confirmLabel: "Reclaim space",
    });
    if (!accepted) return;
    try {
      const response = await api("/gallery/storage/cleanup", {
        method: "POST",
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setStorage(result.data.overview);
      notify(result.message, "success");
    } catch (cleanupError) {
      notify(cleanupError.message, "error");
    }
  }

  function openDetails(item) {
    setSelectedItem(item);
    setEditTitle(item.title || "");
    setEditTags((item.tags || []).join(", "));
    detailModal.current?.showModal();
  }

  return (
    <DashboardLayout>
      <ToastHost toasts={toasts} onDismiss={dismiss} />
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-images text-primary" />
              Gallery
            </h1>
            <p className="mt-1 text-base-content/60">
              Media you have saved for reuse, plus what the app is using on
              disk.
            </p>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <input
              ref={uploadInput}
              type="file"
              multiple
              className="hidden"
              onChange={handleUpload}
            />
            <button
              type="button"
              className="btn btn-primary w-full gap-2 sm:w-auto"
              disabled={uploading || usage?.isFull}
              onClick={() => uploadInput.current?.click()}
            >
              {uploading ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <i className="fa-solid fa-upload" />
              )}
              {usage?.isFull ? "Gallery full" : "Upload media"}
            </button>
          </div>
        </div>

        {error && (
          <div className="alert alert-error mb-4">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
          </div>
        )}

        {usage && (
          <div className="card mb-6 border border-base-200 bg-base-100 shadow">
            <div className="card-body p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide opacity-70">
                  <i className="fa-solid fa-hard-drive text-primary" />
                  Gallery space
                </h2>
                <span className="text-sm">
                  <strong>{usage.usedLabel}</strong> of {usage.quotaLabel} used
                  · {usage.remainingLabel} free
                </span>
              </div>
              <progress
                className={`progress ${quotaTone(usage.percentUsed)} w-full`}
                value={usage.percentUsed}
                max="100"
              />
              {usage.isFull && (
                <p className="text-sm text-error">
                  The gallery is full. Delete some media or raise the limit
                  below.
                </p>
              )}
            </div>
          </div>
        )}

        <div className="mb-4 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <i className="fa-solid fa-magnifying-glass absolute start-3 top-1/2 -translate-y-1/2 text-base-content/50" />
            <input
              type="text"
              className="input w-full ps-10"
              placeholder="Search by name or tag..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div className="tabs tabs-box">
            {MEDIA_FILTERS.map((entry) => (
              <button
                key={entry.key}
                type="button"
                className={`tab gap-1 ${filter === entry.key ? "tab-active" : ""}`}
                onClick={() => setFilter(entry.key)}
              >
                <i className={`fa-solid ${entry.icon}`} />
                <span className="hidden sm:inline">{entry.label}</span>
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="py-16 text-center">
            <span className="loading loading-spinner loading-lg" />
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center text-base-content/40">
            <i className="fa-solid fa-photo-film mb-3 block text-5xl" />
            Nothing here yet. Upload media, or tick “Save to gallery” when
            sending a message.
          </div>
        ) : (
          <div className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {items.map((item) => (
              <div
                key={item.id}
                className="card overflow-hidden border border-base-200 bg-base-100 shadow hover:shadow-md"
              >
                <button
                  type="button"
                  className="flex h-28 items-center justify-center bg-base-200"
                  onClick={() => openDetails(item)}
                >
                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title}
                      className="h-full w-full object-cover"
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <i
                      className={`fa-solid ${TYPE_ICONS[item.mediaType] || "fa-file"} text-4xl opacity-40`}
                    />
                  )}
                </button>
                <div className="card-body p-3">
                  <div className="flex items-start justify-between gap-1">
                    <p
                      className="truncate text-xs font-medium"
                      title={item.title}
                    >
                      {item.title}
                    </p>
                    <ActionMenu
                      label={`Actions for ${item.title}`}
                      buttonClassName="btn btn-ghost btn-xs btn-square"
                      menuClassName="w-40"
                    >
                      <li>
                        <button
                          type="button"
                          className="gap-2"
                          onClick={() => openDetails(item)}
                        >
                          <i className="fa-solid fa-pen" />
                          Details
                        </button>
                      </li>
                      <li>
                        <a href={item.url} download className="gap-2">
                          <i className="fa-solid fa-download" />
                          Download
                        </a>
                      </li>
                      <li>
                        <button
                          type="button"
                          className="gap-2 text-error"
                          onClick={() => removeItem(item)}
                        >
                          <i className="fa-solid fa-trash" />
                          Delete
                        </button>
                      </li>
                    </ActionMenu>
                  </div>
                  <p className="text-[0.65rem] text-base-content/60">
                    {item.sizeLabel}
                    {item.usageCount > 0 ? ` · used ${item.usageCount}×` : ""}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="card border border-base-200 bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2 text-lg">
              <i className="fa-solid fa-server text-secondary" />
              Space manager
            </h2>

            {storage ? (
              <>
                <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {storage.areas.map((area) => (
                    <div
                      key={area.key}
                      className="rounded-box border border-base-200 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-medium">
                          <i
                            className={`fa-solid ${AREA_ICONS[area.key] || "fa-folder"} text-primary`}
                          />
                          {area.label}
                        </span>
                        <span className="badge badge-ghost">
                          {area.sizeLabel}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-base-content/60">
                        {area.description}
                      </p>
                      <p className="mt-1 text-xs text-base-content/50">
                        {area.fileCount} file(s)
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3 rounded-box bg-base-200/60 p-3">
                  <div className="flex-1">
                    <p className="text-sm font-medium">
                      {storage.reclaimable.orphanUploads > 0
                        ? `${storage.reclaimable.orphanUploads} orphaned upload(s) can be reclaimed`
                        : "No orphaned uploads to reclaim"}
                    </p>
                    <p className="text-xs text-base-content/60">
                      Uploads left behind by a failed request, older than six
                      hours and referenced by nothing.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm gap-2"
                    disabled={storage.reclaimable.orphanUploads === 0}
                    onClick={reclaimSpace}
                  >
                    <i className="fa-solid fa-broom" />
                    Reclaim space
                  </button>
                </div>

                <form
                  onSubmit={saveLimit}
                  className="mt-4 flex flex-wrap items-end gap-3"
                >
                  <div className="form-control">
                    <label htmlFor="gallery-limit" className="label py-0">
                      <span className="text-xs">
                        Maximum gallery space (MB)
                      </span>
                    </label>
                    <input
                      id="gallery-limit"
                      type="number"
                      min="1"
                      className="input w-40"
                      value={limitMb}
                      onChange={(event) => setLimitMb(event.target.value)}
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm gap-2"
                  >
                    <i className="fa-solid fa-floppy-disk" />
                    Save limit
                  </button>
                </form>
              </>
            ) : (
              <div className="py-8 text-center">
                <span className="loading loading-spinner" />
              </div>
            )}
          </div>
        </div>

        <dialog
          ref={detailModal}
          className="modal modal-bottom sm:modal-middle"
        >
          <div className="modal-box">
            <form onSubmit={saveDetails}>
              <h3 className="mb-3 text-lg font-bold">Media details</h3>
              {selectedItem?.thumbnailUrl && (
                <img
                  src={selectedItem.thumbnailUrl}
                  alt={selectedItem.title}
                  className="mb-3 max-h-56 w-full rounded-box object-contain"
                />
              )}
              <input
                className="input mb-3 w-full"
                placeholder="Title"
                value={editTitle}
                onChange={(event) => setEditTitle(event.target.value)}
              />
              <input
                className="input w-full"
                placeholder="Tags (comma separated)"
                value={editTags}
                onChange={(event) => setEditTags(event.target.value)}
              />
              {selectedItem && (
                <dl className="mt-4 grid grid-cols-2 gap-2 text-xs text-base-content/70">
                  <div>
                    <dt className="opacity-60">File</dt>
                    <dd className="truncate">{selectedItem.originalName}</dd>
                  </div>
                  <div>
                    <dt className="opacity-60">Size</dt>
                    <dd>{selectedItem.sizeLabel}</dd>
                  </div>
                  <div>
                    <dt className="opacity-60">Added</dt>
                    <dd>{formatDateTime(selectedItem.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="opacity-60">Times used</dt>
                    <dd>{selectedItem.usageCount}</dd>
                  </div>
                </dl>
              )}
              <div className="modal-action">
                <button
                  type="button"
                  className="btn"
                  onClick={() => detailModal.current?.close()}
                >
                  Close
                </button>
                <button type="submit" className="btn btn-primary">
                  Save
                </button>
              </div>
            </form>
          </div>
          <button
            type="button"
            className="modal-backdrop"
            aria-label="Close details"
            onClick={() => detailModal.current?.close()}
          />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
