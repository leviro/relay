import { useCallback, useRef, useState } from "react";
import { useTranslation } from "../lib/i18n.jsx";

const ALERT_CLASS = {
  success: "alert-success",
  error: "alert-error",
  warning: "alert-warning",
  info: "alert-info",
};
const ICON = {
  success: "fa-circle-check",
  error: "fa-circle-xmark",
  warning: "fa-triangle-exclamation",
  info: "fa-circle-info",
};

/** How long a toast stays up. Errors are excluded on purpose — see below. */
const AUTO_DISMISS_MS = 4000;

/**
 * Toast state for a page. Returns `notify(message, type)` plus the list to
 * hand to <ToastHost/>. Replaces the blocking notification calls the old
 * Alpine pages used.
 *
 * **Errors do not auto-dismiss.** A failure toast is usually the only place
 * the reason appears ("Backup failed: the specified bucket does not exist"),
 * and four seconds is not long enough to read one, let alone act on it.
 * Info and success stay transient; errors wait to be dismissed.
 */
export function useToast() {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback(
    (message, type = "info") => {
      if (!message) return;
      const id = nextId.current++;
      setToasts((current) => [...current, { id, message, type }]);
      if (type !== "error") {
        window.setTimeout(() => dismiss(id), AUTO_DISMISS_MS);
      }
    },
    [dismiss],
  );

  return { toasts, notify, dismiss };
}

/**
 * Toasts are this app's main feedback channel, so they have to be announced —
 * a screen-reader user watching a silent DOM insertion has no idea whether
 * anything happened. The live region is rendered even while empty, because a
 * region inserted at the same moment as its content is not reliably announced.
 *
 * Errors are `assertive` (interrupt); everything else is `polite` (wait for a
 * pause). That distinction is what the two roles are for.
 */
export default function ToastHost({ toasts, onDismiss }) {
  const { t } = useTranslation();
  const items = toasts ?? [];

  return (
    <div
      className="toast toast-end z-[9999] max-w-[90vw]"
      // An empty region must not sit over the page swallowing clicks.
      style={items.length ? undefined : { pointerEvents: "none" }}
      aria-live="polite"
      aria-atomic="false"
    >
      {items.map((toast) => (
        <div
          key={toast.id}
          role={toast.type === "error" ? "alert" : "status"}
          aria-live={toast.type === "error" ? "assertive" : "polite"}
          className={`alert ${ALERT_CLASS[toast.type] || "alert-info"} shadow-lg`}
        >
          <i className={`fa-solid ${ICON[toast.type] || ICON.info}`} />
          <span className="text-sm break-words">{toast.message}</span>
          <button
            type="button"
            className="btn btn-xs btn-ghost"
            onClick={() => onDismiss(toast.id)}
            aria-label={t("common.dismiss")}
          >
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
      ))}
    </div>
  );
}
