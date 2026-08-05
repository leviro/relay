import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const AppDialogContext = createContext(null);

const TONE = {
  danger: {
    button: "btn-error",
    icon: "fa-triangle-exclamation text-error",
  },
  warning: {
    button: "btn-warning",
    icon: "fa-circle-exclamation text-warning",
  },
  primary: {
    button: "btn-primary",
    icon: "fa-circle-question text-primary",
  },
};

function normalizeOptions(options) {
  if (typeof options === "string") return { message: options };
  return options || {};
}

export function AppDialogProvider({ children }) {
  const modal = useRef(null);
  const resolver = useRef(null);
  const [request, setRequest] = useState(null);

  const confirm = useCallback((options) => {
    const next = normalizeOptions(options);
    return new Promise((resolve) => {
      resolver.current?.(false);
      resolver.current = resolve;
      setRequest({
        title: "Please confirm",
        confirmLabel: "Confirm",
        cancelLabel: "Cancel",
        tone: "primary",
        ...next,
      });
    });
  }, []);

  const settle = useCallback((accepted) => {
    const resolve = resolver.current;
    resolver.current = null;
    if (modal.current?.open) modal.current.close();
    setRequest(null);
    resolve?.(accepted);
  }, []);

  useEffect(() => {
    if (request && !modal.current?.open) modal.current?.showModal();
  }, [request]);

  useEffect(
    () => () => {
      resolver.current?.(false);
      resolver.current = null;
    },
    [],
  );

  const tone = TONE[request?.tone] || TONE.primary;

  // An inline object here would be a new reference on every render of the
  // provider, re-rendering every consumer in the app each time a dialog opens
  // or closes. `confirm` is already stable, so the wrapper should be too.
  const contextValue = useMemo(() => ({ confirm }), [confirm]);

  return (
    <AppDialogContext value={contextValue}>
      {children}
      <dialog
        ref={modal}
        className="modal modal-bottom sm:modal-middle"
        onCancel={(event) => {
          event.preventDefault();
          settle(false);
        }}
        onClose={() => {
          if (resolver.current) settle(false);
        }}
      >
        {request && (
          <div className="modal-box max-w-md border border-base-200 p-0 shadow-2xl">
            <div className="flex items-start gap-4 p-6">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-base-200">
                <i className={`fa-solid text-xl ${tone.icon}`} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-bold">{request.title}</h2>
                <p className="mt-2 whitespace-pre-line text-sm leading-6 text-base-content/70">
                  {request.message}
                </p>
              </div>
            </div>
            <div className="modal-action m-0 border-t border-base-200 bg-base-200/40 px-6 py-4">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => settle(false)}
              >
                {request.cancelLabel}
              </button>
              <button
                type="button"
                className={`btn ${tone.button}`}
                onClick={() => settle(true)}
              >
                {request.confirmLabel}
              </button>
            </div>
          </div>
        )}
        <button
          type="button"
          className="modal-backdrop border-0 p-0"
          aria-label="Cancel and close dialog"
          onClick={() => settle(false)}
        />
      </dialog>
    </AppDialogContext>
  );
}

export function useAppDialog() {
  const value = useContext(AppDialogContext);
  if (!value) {
    throw new Error("useAppDialog must be used inside AppDialogProvider");
  }
  return value;
}
