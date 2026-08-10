import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { formatCount } from "../lib/date.js";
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
 * How many toasts may be on screen at once.
 *
 * The stack sits over the page, so an unbounded one is a way to make the app
 * unusable by accident — five identical "Connection started" toasts already
 * reached down past the header.
 */
const MAX_VISIBLE = 4;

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

      let id = null;
      setToasts((current) => {
        // The same message again is one event repeating, not several worth
        // reading: clicking Connect five times raised five identical toasts
        // that filled the corner and buried the ones underneath. It counts up
        // in place instead.
        const existing = current.find(
          (toast) => toast.message === message && toast.type === type,
        );
        if (existing) {
          id = existing.id;
          return current.map((toast) =>
            toast.id === existing.id
              ? { ...toast, count: (toast.count ?? 1) + 1 }
              : toast,
          );
        }

        id = nextId.current++;
        const next = [...current, { id, message, type, count: 1 }];
        // A burst must never grow tall enough to cover the page. The oldest go
        // first, and an error is kept over an info: it is the one that still
        // needs reading.
        if (next.length <= MAX_VISIBLE) return next;
        const surplus = next.length - MAX_VISIBLE;
        const droppable = next.filter((toast) => toast.type !== "error");
        const dropped = new Set(
          (droppable.length >= surplus ? droppable : next)
            .slice(0, surplus)
            .map((toast) => toast.id),
        );
        for (const gone of dropped) {
          const timer = timers.current.get(gone);
          if (timer !== undefined) {
            window.clearTimeout(timer);
            timers.current.delete(gone);
          }
        }
        return next.filter((toast) => !dropped.has(toast.id));
      });

      if (id === null || type === "error") return;
      // Repeating restarts the clock, so a message that keeps arriving stays
      // up while it is still happening.
      const running = timers.current.get(id);
      if (running !== undefined) window.clearTimeout(running);
      timers.current.set(
        id,
        window.setTimeout(() => dismiss(id), AUTO_DISMISS_MS),
      );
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
  const hostRef = useRef(null);

  /**
   * The stack lives in the **top layer**.
   *
   * A `<dialog>` opened with `showModal()` is promoted to the top layer, which
   * sits above every stacking context on the page — so a `z-index: 9999`
   * toast was still painted underneath any open modal. Every error raised
   * while a dialog was open therefore appeared to vanish: the operator saw a
   * form that did nothing and no message explaining why.
   *
   * A `popover` is the other thing the browser promotes, so the host declares
   * itself one and opens it whenever there is something to show. Where
   * popovers are unsupported the call is simply skipped and the toast renders
   * as it did before — below a modal, but not lost.
   */
  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof host.showPopover !== "function") return;
    try {
      if (items.length > 0) host.showPopover();
      else host.hidePopover();
    } catch {
      // `showPopover` throws if it is already open (and `hidePopover` if it is
      // already closed); either way the state is what we wanted.
    }
  }, [items.length]);

  return (
    <div
      ref={hostRef}
      popover="manual"
      // Top of the page, not the bottom: an error belongs where the eye
      // already is — over the dialog it refers to.
      className="toast-stack"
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
          {toast.count > 1 && (
            <span className="badge badge-sm shrink-0">
              {formatCount(toast.count)}
            </span>
          )}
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
