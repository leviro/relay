import { useCallback, useEffect, useRef, useState } from "react";
import { apiJson, isAbortError } from "../lib/api.js";
import { useTranslation } from "../lib/i18n.jsx";

const MEDIA_FILTERS = [
  { key: "all", labelKey: "common.all" },
  { key: "image", labelKey: "media.images" },
  { key: "video", labelKey: "media.video" },
  { key: "audio", labelKey: "media.audio" },
  { key: "document", labelKey: "media.files" },
];

const TYPE_ICONS = {
  image: "fa-image",
  video: "fa-video",
  audio: "fa-music",
  document: "fa-file",
};

/**
 * Modal for choosing media the user has already saved to the gallery, so a
 * frequently-sent image doesn't have to be re-uploaded each time.
 *
 * @param {object} props
 * @param {import("react").RefObject<HTMLDialogElement>} props.modalRef
 * @param {(items: object[]) => void} props.onConfirm receives the chosen items
 * @param {boolean} [props.multiple] allow selecting more than one item
 * @param {string} [props.mediaType] restrict to one kind of media
 */
export default function GalleryPicker({
  modalRef,
  onConfirm,
  multiple = true,
  mediaType,
}) {
  const { t } = useTranslation();
  const [items, setItems] = useState([]);
  const [usage, setUsage] = useState(null);
  const [filter, setFilter] = useState(mediaType || "all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const searchTimer = useRef(null);

  const load = useCallback(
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

  // Debounced so typing in the search box doesn't fire a request per keystroke,
  // and aborted on cleanup: debouncing thins the requests but does not order
  // them, so without the abort a slow "ab" can land after a fast "abc" and
  // overwrite the newer results.
  useEffect(() => {
    const controller = new AbortController();
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(
      () => load(controller.signal),
      search ? 300 : 0,
    );
    return () => {
      clearTimeout(searchTimer.current);
      controller.abort();
    };
  }, [load, search]);

  function toggle(item) {
    setSelected((current) => {
      const exists = current.some((entry) => entry.id === item.id);
      if (exists) return current.filter((entry) => entry.id !== item.id);
      return multiple ? [...current, item] : [item];
    });
  }

  function confirm() {
    onConfirm(selected);
    setSelected([]);
    modalRef.current?.close();
  }

  return (
    <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
      <div className="modal-box max-w-4xl">
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <i className="fa-solid fa-images text-primary" />
          {t("gallery.pickerTitle")}
        </h3>
        {usage && (
          <p className="mt-1 text-xs text-base-content/60">
            {t("gallery.usage", {
              count: usage.itemCount,
              used: usage.usedLabel,
              quota: usage.quotaLabel,
            })}
          </p>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <i className="fa-solid fa-magnifying-glass absolute start-3 top-1/2 -translate-y-1/2 text-base-content/50" />
            <input
              type="text"
              className="input w-full ps-10"
              placeholder={t("gallery.searchPlaceholder")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {!mediaType && (
            <div className="tabs tabs-box">
              {MEDIA_FILTERS.map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  className={`tab ${filter === entry.key ? "tab-active" : ""}`}
                  onClick={() => setFilter(entry.key)}
                >
                  {t(entry.labelKey)}
                </button>
              ))}
            </div>
          )}
        </div>

        {error && (
          <div className="alert alert-error mt-3 text-sm">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-4 max-h-80 overflow-y-auto">
          {loading ? (
            <div className="py-10 text-center">
              <span className="loading loading-spinner loading-lg" />
            </div>
          ) : items.length === 0 ? (
            <div className="py-10 text-center text-base-content/50">
              <i className="fa-solid fa-photo-film mb-3 block text-4xl opacity-30" />
              {t("gallery.pickerEmpty")}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {items.map((item) => {
                const isSelected = selected.some(
                  (entry) => entry.id === item.id,
                );
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggle(item)}
                    aria-pressed={isSelected}
                    className={`overflow-hidden rounded-box border text-start transition-colors ${
                      isSelected
                        ? "border-primary ring-2 ring-primary/40"
                        : "border-base-200 hover:border-base-300"
                    }`}
                  >
                    <div className="flex h-24 items-center justify-center bg-base-200">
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
                          className={`fa-solid ${TYPE_ICONS[item.mediaType] || "fa-file"} text-3xl opacity-40`}
                        />
                      )}
                    </div>
                    <div className="p-2">
                      <p className="truncate text-xs font-medium">
                        {item.title}
                      </p>
                      <p className="text-[0.65rem] text-base-content/60">
                        {item.sizeLabel}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-action">
          <span className="me-auto self-center text-sm text-base-content/60">
            {selected.length > 0
              ? t("common.selectedCount", { count: selected.length })
              : ""}
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setSelected([]);
              modalRef.current?.close();
            }}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={selected.length === 0}
            onClick={confirm}
          >
            {selected.length > 0
              ? t("gallery.useCount", { count: selected.length })
              : t("gallery.use")}
          </button>
        </div>
      </div>
      <button
        type="button"
        className="modal-backdrop"
        aria-label={t("gallery.closePicker")}
        onClick={() => modalRef.current?.close()}
      />
    </dialog>
  );
}
