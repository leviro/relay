import { useCallback, useRef, useState } from "react";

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

/**
 * Toast state for a page. Returns `notify(message, type)` plus the list to
 * hand to <ToastHost/>. Replaces the blocking window.alert()/showToast()
 * calls the old Alpine pages used.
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
      window.setTimeout(() => dismiss(id), 4000);
    },
    [dismiss],
  );

  return { toasts, notify, dismiss };
}

export default function ToastHost({ toasts, onDismiss }) {
  if (!toasts?.length) return null;

  return (
    <div className="toast toast-end z-[9999] max-w-[90vw]">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`alert ${ALERT_CLASS[toast.type] || "alert-info"} shadow-lg`}
        >
          <i className={`fa-solid ${ICON[toast.type] || ICON.info}`} />
          <span className="text-sm break-words">{toast.message}</span>
          <button
            type="button"
            className="btn btn-xs btn-ghost"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss"
          >
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
      ))}
    </div>
  );
}
