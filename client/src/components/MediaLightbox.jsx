import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * Full-viewport media viewer.
 *
 * Three details are what make it behave like a viewer rather than a large
 * black box, and the previous inline version got all three wrong:
 *
 * **It is portalled into `document.body`.** `position: fixed` is resolved
 * against the nearest ancestor carrying a `transform`, `filter` or `contain`,
 * not against the viewport — and the compose page has several. Rendered in
 * place, the overlay was clipped to the content column, leaving the sidebar,
 * the header and a live scrollbar visible beside it.
 *
 * **The page behind it is frozen.** Without locking the body, the wheel keeps
 * scrolling the form underneath, so closing the viewer leaves the operator
 * somewhere they never navigated to.
 *
 * **Escape is bound to the document.** A `onKeyDown` on the overlay only fires
 * when the overlay has focus, and nothing had focused it — so the documented
 * shortcut did nothing at all.
 *
 * @param {object} props
 * @param {{type: "image"|"video", src: string, title?: string}|null} props.media
 * @param {() => void} props.onClose
 */
export default function MediaLightbox({ media, onClose }) {
  const { t } = useTranslation();
  const closeRef = useRef(null);
  // Whatever had focus when the viewer opened, so closing returns the operator
  // to the thumbnail they came from rather than to the top of the document.
  const restoreFocusRef = useRef(null);

  useEffect(() => {
    if (!media) return undefined;

    restoreFocusRef.current = document.activeElement;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Focus moves into the dialog so the close button is the first tab stop
    // and a screen reader announces the viewer rather than reading on from the
    // form behind it.
    closeRef.current?.focus();

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      restoreFocusRef.current?.focus?.();
    };
  }, [media, onClose]);

  if (!media) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center overflow-hidden bg-black/95"
      role="dialog"
      aria-modal="true"
      aria-label={media.title || t("compose.mediaPreview")}
    >
      {/* A backdrop button rather than a click handler on the container: the
          media sits above it, so clicking the picture itself never closes. */}
      <button
        type="button"
        className="absolute inset-0 h-full w-full cursor-default"
        aria-label={t("common.close")}
        tabIndex={-1}
        onClick={onClose}
      />

      <button
        type="button"
        ref={closeRef}
        className="btn btn-circle btn-sm absolute end-4 top-4 z-10 border-none bg-white/15 text-white hover:bg-white/25"
        aria-label={t("common.close")}
        onClick={onClose}
      >
        <i className="fa-solid fa-xmark text-lg" />
      </button>

      {media.title && (
        <p className="pointer-events-none absolute start-4 top-6 z-10 max-w-[60%] truncate text-sm text-white/70">
          {media.title}
        </p>
      )}

      <div className="pointer-events-none relative flex max-h-full max-w-full items-center justify-center p-6">
        {media.type === "video" ? (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video
            src={media.src}
            controls
            autoPlay
            className="pointer-events-auto max-h-[90vh] max-w-[90vw] object-contain"
          >
            <track kind="captions" />
          </video>
        ) : (
          <img
            src={media.src}
            alt={media.title || t("compose.fullSizePreview")}
            className="max-h-[90vh] max-w-[90vw] object-contain"
          />
        )}
      </div>

      {/* Centred with `inset-x-0 text-center` rather than a translate, which
          would be measured from the wrong edge in RTL. */}
      <p className="pointer-events-none absolute inset-x-0 bottom-5 text-center text-xs text-white/40">
        {t("compose.pressEscToClose")}
      </p>
    </div>,
    document.body,
  );
}
