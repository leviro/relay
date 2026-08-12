import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import ActionMenu from "../components/ActionMenu.jsx";
import { useAppDialog } from "../components/AppDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import Pager from "../components/Pager.jsx";
import ScrollTabs from "../components/ScrollTabs.jsx";
import { useToast } from "../components/Toast.jsx";
import { api, apiJson, isAbortError } from "../lib/api.js";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { partitionShareFiles } from "../lib/shareImport.js";
import {
  clearPendingShare,
  discardShare,
  readShare,
} from "../lib/shareInbox.js";
import { fetchUploadLimits } from "../lib/uploadLimits.js";
import usePagedList from "../lib/usePagedList.js";

const MEDIA_FILTERS = [
  { key: "all", labelKey: "common.all", icon: "fa-layer-group" },
  { key: "image", labelKey: "media.images", icon: "fa-image" },
  { key: "video", labelKey: "media.video", icon: "fa-video" },
  { key: "audio", labelKey: "media.audio", icon: "fa-music" },
  { key: "document", labelKey: "media.files", icon: "fa-file" },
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
  const { t } = useTranslation();
  const uploadInput = useRef(null);
  const detailModal = useRef(null);
  const { confirm } = useAppDialog();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const shareId = searchParams.get("share") || "";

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

  /**
   * The one upload path.
   *
   * Split out of the input's change handler so a share can use it unchanged —
   * same endpoint, same field name, same counting of what was stored,
   * deduplicated and rejected. A second implementation for shared files would
   * be a second place for the gallery's quota handling to drift.
   *
   * @param {File[]} files
   * @returns {Promise<boolean>} whether the upload succeeded
   */
  const uploadFiles = useCallback(
    async (files) => {
      if (files.length === 0) return false;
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

        // Built from the counts rather than echoing `result.message`, which is
        // English prose. The response already carries everything the sentence
        // needs, so no server change is required to say it in Arabic.
        const stored = result.data.items || [];
        const failed = result.data.errors || [];
        const deduped = stored.filter((item) => item.deduplicated);
        const parts = [t("gallery.uploaded", { count: stored.length })];
        if (failed.length > 0) {
          parts.push(t("gallery.uploadRejected", { count: failed.length }));
        }
        if (deduped.length > 0) {
          parts.push(t("gallery.deduplicated", { count: deduped.length }));
        }
        notify(parts.join(" "), failed.length > 0 ? "warning" : "success");
        await Promise.all([loadGallery(), loadStorage()]);
        return true;
      } catch (uploadError) {
        notify(uploadError.message || t("gallery.uploadFailed"), "error");
        return false;
      } finally {
        setUploading(false);
        // Reset so re-picking the same file fires a change event again.
        if (uploadInput.current) uploadInput.current.value = "";
      }
    },
    [loadGallery, loadStorage, notify, t],
  );

  function handleUpload(event) {
    uploadFiles([...(event.target.files || [])]);
  }

  // A share the operator sent to the gallery rather than to Compose. The files
  // are already in Cache Storage; this puts them through the ordinary upload
  // and then frees the bucket — but only if the upload actually succeeded, so
  // a failed one can be retried from the same share instead of vanishing.
  const consumedShare = useRef("");
  useEffect(() => {
    if (!shareId || consumedShare.current === shareId) return;
    consumedShare.current = shareId;
    let cancelled = false;

    const dropShareParam = () =>
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("share");
          return next;
        },
        { replace: true },
      );

    (async () => {
      try {
        const share = await readShare(shareId);
        if (cancelled) return;
        if (!share) {
          notify(t("share.error.expired"), "warning");
          dropShareParam();
          return;
        }

        const limits = await fetchUploadLimits().catch(() => null);
        const { accepted, rejected } = await partitionShareFiles(
          share.files,
          limits,
        );
        if (cancelled) return;

        if (rejected.length > 0) {
          notify(t("share.skipped", { count: rejected.length }), "warning");
        }
        if (accepted.length === 0) {
          notify(t("share.error.empty"), "warning");
          dropShareParam();
          return;
        }

        // The endpoint accepts a bounded number per request, so a larger share
        // goes up in batches rather than being silently truncated.
        const perRequest =
          limits?.maxFilesPerGalleryUpload > 0
            ? limits.maxFilesPerGalleryUpload
            : accepted.length;
        let allStored = true;
        for (let index = 0; index < accepted.length; index += perRequest) {
          const batch = accepted
            .slice(index, index + perRequest)
            .map((row) => row.file);
          const stored = await uploadFiles(batch);
          if (!stored) allStored = false;
          if (cancelled) return;
        }

        if (allStored) {
          await discardShare(shareId);
          clearPendingShare();
        }
        dropShareParam();
      } catch {
        if (cancelled) return;
        notify(t("share.error.unreadable"), "error");
        dropShareParam();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [shareId, setSearchParams, uploadFiles, notify, t]);

  async function removeItem(item) {
    const accepted = await confirm({
      title: t("gallery.deleteTitle"),
      message: t("gallery.deleteBody", { title: item.title }),
      confirmLabel: t("common.delete"),
      tone: "danger",
    });
    if (!accepted) return;
    try {
      const response = await api(`/gallery/${item.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      setUsage(result.data.usage);
      notify(t("gallery.deleted"), "success");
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
      notify(t("gallery.updated"), "success");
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
      notify(
        result.data.usage?.isFull
          ? t("gallery.limitSavedBelowUsage")
          : t("gallery.limitSaved"),
        result.data.usage?.isFull ? "warning" : "success",
      );
      await loadStorage();
    } catch (limitError) {
      notify(limitError.message, "error");
    }
  }

  async function reclaimSpace() {
    const accepted = await confirm({
      title: t("gallery.reclaimTitle"),
      message: t("gallery.reclaimBody"),
      confirmLabel: t("gallery.reclaim"),
    });
    if (!accepted) return;
    try {
      const response = await api("/gallery/storage/cleanup", {
        method: "POST",
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setStorage(result.data.overview);
      notify(
        result.data.deleted === 0
          ? t("gallery.nothingReclaimed")
          : t("gallery.reclaimed", { count: result.data.deleted }),
        "success",
      );
    } catch (cleanupError) {
      notify(cleanupError.message, "error");
    }
  }

  // The gallery is quota-bounded, not small: 4 GB of thumbnails is a very
  // long scroll.
  const gallery = usePagedList(items, 20);

  /** Whether the two editable fields differ from what the item holds. */
  const detailsChanged =
    Boolean(selectedItem) &&
    (editTitle !== (selectedItem.title || "") ||
      editTags !== (selectedItem.tags || []).join(", "));

  function openDetails(item) {
    setSelectedItem(item);
    setEditTitle(item.title || "");
    setEditTags((item.tags || []).join(", "));
    detailModal.current?.showModal();
  }

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
              <i className="fa-solid fa-images text-primary" />
              {t("nav.gallery")}
            </h1>
            <p className="mt-1 text-base-content/60">{t("gallery.subtitle")}</p>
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
              {usage?.isFull ? t("gallery.full") : t("gallery.upload")}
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
                  {t("gallery.space")}
                </h2>
                <span className="text-sm">
                  <strong>{usage.usedLabel}</strong>{" "}
                  {t("gallery.spaceSummary", {
                    quota: usage.quotaLabel,
                    remaining: usage.remainingLabel,
                  })}
                </span>
              </div>
              <progress
                className={`progress ${quotaTone(usage.percentUsed)} w-full`}
                value={usage.percentUsed}
                max="100"
              />
              {usage.isFull && (
                <p className="text-sm text-error">{t("gallery.fullHint")}</p>
              )}
            </div>
          </div>
        )}

        <div className="mb-4 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <i className="fa-solid fa-magnifying-glass absolute start-3 top-1/2 -translate-y-1/2 text-base-content/50" />
            <input
              autoComplete="off"
              type="text"
              className="input w-full ps-10"
              placeholder={t("gallery.searchByNameOrTag")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <ScrollTabs
            ariaLabel={t("gallery.filterByType")}
            // The five icons are unambiguous on their own, so the labels only
            // appear once there is room for them.
            hideLabelsBelow="sm"
            value={filter}
            onChange={setFilter}
            items={MEDIA_FILTERS.map((entry) => ({
              value: entry.key,
              label: t(entry.labelKey),
              icon: entry.icon,
            }))}
          />
        </div>

        {loading ? (
          <div className="py-16 text-center">
            <span className="loading loading-spinner loading-lg" />
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center text-base-content/40 flex w-full flex-col justify-center items-center gap-2">
            <i className="fa-solid fa-photo-film mb-3 block text-5xl" />
            {t("gallery.empty")}
          </div>
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {gallery.visible.map((item) => (
                <div
                  key={item.id}
                  className="card overflow-hidden border border-base-200 bg-base-100 shadow hover:shadow-md"
                >
                  <button
                    type="button"
                    className="relative flex h-28 items-center justify-center bg-base-200"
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
                    ) : item.mediaType === "video" ? (
                      /* A grid of identical grey film icons said nothing about
                       which clip is which. The browser can draw the frame
                       itself: `preload="metadata"` plus `#t=0.1` fetches only
                       the header and the first frame — no server-side
                       thumbnailing, and ffmpeg is not installed anyway. */
                      <>
                        <video
                          src={`${item.url}#t=0.1`}
                          className="h-full w-full object-cover"
                          preload="metadata"
                          muted
                          playsInline
                          aria-label={item.title}
                        >
                          <track kind="captions" />
                        </video>
                        <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-white">
                          <i className="fa-solid fa-circle-play text-3xl drop-shadow" />
                        </span>
                      </>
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
                        label={t("gallery.itemActions", { title: item.title })}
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
                            {t("gallery.details")}
                          </button>
                        </li>
                        <li>
                          <a href={item.url} download className="gap-2">
                            <i className="fa-solid fa-download" />
                            {t("gallery.download")}
                          </a>
                        </li>
                        <li>
                          <button
                            type="button"
                            className="gap-2 text-error"
                            onClick={() => removeItem(item)}
                          >
                            <i className="fa-solid fa-trash" />
                            {t("common.delete")}
                          </button>
                        </li>
                      </ActionMenu>
                    </div>
                    <p className="text-[0.65rem] text-base-content/60">
                      {item.sizeLabel}
                      {item.usageCount > 0
                        ? ` · ${t("gallery.usedTimes", { count: item.usageCount })}`
                        : ""}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <Pager {...gallery} onChange={gallery.setPage} className="mb-8" />
          </>
        )}

        <div className="card border border-base-200 bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2 text-lg">
              <i className="fa-solid fa-server text-secondary" />
              {t("gallery.spaceManager")}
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
                          {t(`storageArea.${area.key}.label`, {
                            defaultValue: area.label,
                          })}
                        </span>
                        <span className="badge badge-ghost">
                          {area.sizeLabel}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-base-content/60">
                        {t(`storageArea.${area.key}.description`, {
                          defaultValue: area.description,
                        })}
                      </p>
                      <p className="mt-1 text-xs text-base-content/50">
                        {t("gallery.fileCount", { count: area.fileCount })}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3 rounded-box bg-base-200/60 p-3">
                  <div className="flex-1">
                    <p className="text-sm font-medium">
                      {storage.reclaimable.orphanUploads > 0
                        ? t("gallery.orphanCount", {
                            count: storage.reclaimable.orphanUploads,
                          })
                        : t("gallery.noOrphans")}
                    </p>
                    <p className="text-xs text-base-content/60">
                      {t("gallery.orphanHint")}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm gap-2"
                    disabled={storage.reclaimable.orphanUploads === 0}
                    onClick={reclaimSpace}
                  >
                    <i className="fa-solid fa-broom" />
                    {t("gallery.reclaim")}
                  </button>
                </div>

                <form
                  onSubmit={saveLimit}
                  className="mt-4 flex flex-wrap items-end gap-3"
                >
                  <div className="form-control">
                    <label htmlFor="gallery-limit" className="label py-0">
                      <span className="text-xs">{t("gallery.maxSpace")}</span>
                    </label>
                    <input
                      autoComplete="off"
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
                    {t("gallery.saveLimit")}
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

        {/* `onClose` clears the item, which unmounts the `<video>`/`<audio>`
            inside. A `<dialog>` that is closed is still in the DOM and a media
            element in it keeps playing — so closing this dialog left a clip
            audible with nothing on screen to pause it. Clearing on the
            element's own `close` event covers Escape and the backdrop too, not
            just the button. */}
        <dialog
          ref={detailModal}
          className="modal modal-bottom sm:modal-middle"
          onClose={() => setSelectedItem(null)}
        >
          <div className="modal-box">
            <form onSubmit={saveDetails}>
              <h3 className="mb-3 text-lg font-bold">
                {t("gallery.mediaDetails")}
              </h3>
              {selectedItem?.thumbnailUrl ? (
                <img
                  src={selectedItem.thumbnailUrl}
                  alt={selectedItem.title}
                  className="mb-3 max-h-56 w-full rounded-box object-contain"
                />
              ) : selectedItem?.mediaType === "video" ? (
                // Playable here rather than a still: the dialog is where the
                // operator goes to check *which* clip this is.
                <video
                  src={selectedItem.url}
                  className="mb-3 max-h-56 w-full rounded-box bg-base-200 object-contain"
                  controls
                  preload="metadata"
                  playsInline
                >
                  <track kind="captions" />
                </video>
              ) : selectedItem?.mediaType === "audio" ? (
                <audio
                  src={selectedItem.url}
                  className="mb-3 w-full"
                  controls
                  preload="metadata"
                />
              ) : null}
              <input
                autoComplete="off"
                className="input mb-3 w-full"
                placeholder={t("gallery.titleField")}
                value={editTitle}
                onChange={(event) => setEditTitle(event.target.value)}
              />
              <input
                autoComplete="off"
                className="input w-full"
                placeholder={t("gallery.tagsField")}
                value={editTags}
                onChange={(event) => setEditTags(event.target.value)}
              />
              {selectedItem && (
                <dl className="mt-4 grid grid-cols-2 gap-2 text-xs text-base-content/70">
                  <div>
                    <dt className="opacity-60">{t("gallery.file")}</dt>
                    <dd className="truncate">{selectedItem.originalName}</dd>
                  </div>
                  <div>
                    <dt className="opacity-60">{t("gallery.size")}</dt>
                    <dd>{selectedItem.sizeLabel}</dd>
                  </div>
                  <div>
                    <dt className="opacity-60">{t("gallery.added")}</dt>
                    <dd>{formatDateTime(selectedItem.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="opacity-60">{t("gallery.timesUsed")}</dt>
                    <dd>{formatCount(selectedItem.usageCount)}</dd>
                  </div>
                </dl>
              )}
              <div className="modal-action">
                {/* Download sits with the verbs, not with the metadata: the
                    operator's question here is "what is this clip", and after
                    looking at it the next thing they want is a copy. It is a
                    plain link so the browser's own download machinery handles
                    it — a fetch-and-blob would buffer a 20 MB video in memory
                    to achieve the same thing. */}
                {selectedItem && (
                  <a
                    href={selectedItem.url}
                    download={selectedItem.originalName}
                    className="btn btn-outline gap-2 me-auto"
                  >
                    <i className="fa-solid fa-download" />
                    {t("gallery.download")}
                  </a>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => detailModal.current?.close()}
                >
                  {t("common.close")}
                </button>
                {/* Disabled until something changed, which is what says what
                    it saves: the name and the tags directly above it. Always
                    enabled, it read as a general-purpose "save" with no
                    visible subject. */}
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!detailsChanged}
                >
                  {t("gallery.saveDetails")}
                </button>
              </div>
            </form>
          </div>
          <button
            type="button"
            className="modal-backdrop"
            aria-label={t("gallery.closeDetails")}
            onClick={() => detailModal.current?.close()}
          />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
