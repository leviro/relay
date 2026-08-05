import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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

const ToastContext = createContext(null);

/**
 * One toast stack for the whole app.
 *
 * This used to be per-page state with a `<ToastHost/>` rendered by each page,
 * which meant every page owned its own fixed-position overlay: two of them
 * could be mounted at once during a route transition (stacking two lists in the
 * same corner), and a toast raised by an action that navigates away — "Backup
 * started", then straight to the run list — unmounted before anyone read it.
 * Mounted once above the router, the stack outlives navigation and there is
 * exactly one live region for screen readers to track.
 *
 * **Errors do not auto-dismiss.** A failure toast is usually the only place
 * the reason appears ("Backup failed: the specified bucket does not exist"),
 * and four seconds is not long enough to read one, let alone act on it.
 * Info and success stay transient; errors wait to be dismissed.
 */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback(
    (message, type = "info") => {
      if (!message) return;
      const id = nextId.current++;
      setToasts((current) => [...current, { id, message, type }]);
      if (type !== "error") {
        timers.current.set(
          id,
          window.setTimeout(() => dismiss(id), AUTO_DISMISS_MS),
        );
      }
    },
    [dismiss],
  );

  // The provider outlives every page now, so its pending timers are the one
  // thing that could leak across a full unmount (a logout, a hot reload).
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) window.clearTimeout(timer);
      pending.clear();
    };
  }, []);

  // `notify` and `dismiss` are already stable, so consumers can list `notify`
  // in an effect's dependencies (several do) without re-subscribing on every
  // render — but the wrapper object has to be stable too, or every consumer
  // re-renders each time any toast appears or clears.
  const value = useMemo(() => ({ notify, dismiss }), [notify, dismiss]);

  return (
    <ToastContext value={value}>
      {children}
      <ToastHost toasts={toasts} onDismiss={dismiss} />
    </ToastContext>
  );
}

/**
 * @returns {{notify: (message: string, type?: "info"|"success"|"warning"|"error") => void,
 *   dismiss: (id: number) => void}}
 */
export function useToast() {
  const value = useContext(ToastContext);
  if (!value) {
    throw new Error("useToast must be used inside <ToastProvider>");
  }
  return value;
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
