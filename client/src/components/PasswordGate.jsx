import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api } from "../lib/api.js";
import { useTranslation } from "../lib/i18n.jsx";
import ModalBackdrop from "./ModalBackdrop.jsx";

/**
 * "Type your password once" for the actions that mint a credential — an API
 * key, a webhook signing secret.
 *
 * `await ensurePassword()` returns true when the caller may proceed. The first
 * time in a browser session it opens a prompt; afterwards it returns
 * immediately, because the server remembers the confirmation for the session
 * (a short-lived httpOnly cookie — the password itself is never kept anywhere
 * in the browser).
 *
 * `sessionStorage` holds one boolean, and only to decide whether to open the
 * prompt at all. Forging it changes nothing: the server asks again.
 */

const PasswordGateContext = createContext(null);

const HINT_KEY = "leviro-relay-password-confirmed";

function readHint() {
  try {
    return window.sessionStorage.getItem(HINT_KEY) === "1";
  } catch {
    // Private mode / storage disabled — fall back to always prompting, which
    // still works, just less pleasantly.
    return false;
  }
}

function writeHint(value) {
  try {
    if (value) window.sessionStorage.setItem(HINT_KEY, "1");
    else window.sessionStorage.removeItem(HINT_KEY);
  } catch {
    /* nothing to do */
  }
}

export function PasswordGateProvider({ children }) {
  const { t } = useTranslation();
  const modal = useRef(null);
  const inputRef = useRef(null);
  const resolver = useRef(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const settle = useCallback((confirmed) => {
    const resolve = resolver.current;
    resolver.current = null;
    if (modal.current?.open) modal.current.close();
    setOpen(false);
    setPassword("");
    setError(null);
    resolve?.(confirmed);
  }, []);

  const ensurePassword = useCallback(() => {
    if (readHint()) return Promise.resolve(true);
    return new Promise((resolve) => {
      resolver.current?.(false);
      resolver.current = resolve;
      setPassword("");
      setError(null);
      setOpen(true);
    });
  }, []);

  useEffect(() => {
    if (open && !modal.current?.open) {
      modal.current?.showModal();
      // Only auto-focus on fine-pointer (desktop) devices so mobile touch
      // keyboards do not jump open unexpectedly on dialog mount.
      if (window.matchMedia?.("(pointer: fine)")?.matches) {
        inputRef.current?.focus();
      }
    }
  }, [open]);

  // A resolver left hanging on unmount would leave its caller awaiting for
  // ever.
  useEffect(
    () => () => {
      resolver.current?.(false);
      resolver.current = null;
    },
    [],
  );

  async function submit(event) {
    event.preventDefault();
    if (!password) return;
    setBusy(true);
    setError(null);
    try {
      const response = await api("/auth/confirm-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const payload = await response.json();
      if (!payload.success) {
        // The server answers with a bare code, never prose, so the wording
        // here is the operator's own language.
        const codes = {
          PASSWORD_INVALID: "password.wrong",
          PASSWORD_RATE_LIMITED: "password.tooManyAttempts",
        };
        setError(t(codes[payload.error] ?? "password.failed"));
        return;
      }
      writeHint(true);
      settle(true);
    } catch {
      setError(t("password.failed"));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Confirm, run, and cope with a grant that expired underneath us.
   *
   * The session hint can outlive the server's cookie (an eight-hour ceiling, a
   * restart). Without this the action would just fail with a code the operator
   * cannot act on; with it, they get the prompt they would have got anyway.
   *
   * @param {() => Promise<object>} perform returns the parsed payload
   * @returns {Promise<object|null>} null when the operator cancelled
   */
  const runGuarded = useCallback(
    async (perform) => {
      if (!(await ensurePassword())) return null;

      // Callers come in two shapes: some return the parsed payload (`api`),
      // others throw on failure (`apiJson`). Both have to be recognised, or
      // the retry only works for half the pages.
      try {
        const payload = await perform();
        const code = payload?.error?.code ?? payload?.error;
        if (payload?.success !== false || code !== "PASSWORD_REQUIRED") {
          return payload;
        }
      } catch (error) {
        if (!String(error?.message ?? "").includes("PASSWORD_REQUIRED")) {
          throw error;
        }
      }

      writeHint(false);
      if (!(await ensurePassword())) return null;
      return perform();
    },
    [ensurePassword],
  );

  const value = useMemo(
    () => ({ ensurePassword, runGuarded }),
    [ensurePassword, runGuarded],
  );

  return (
    <PasswordGateContext value={value}>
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
        <div className="modal-box max-w-md">
          <h3 className="flex items-center gap-2 text-lg font-bold">
            <i className="fa-solid fa-lock text-primary" />
            {t("password.title")}
          </h3>
          <p className="mt-2 text-sm text-base-content/70">
            {t("password.hint")}
          </p>

          <form onSubmit={submit}>
            {/* The field's only visible text was its placeholder, which is
                not an accessible name — a screen reader announced "edit text,
                blank" for the one control standing between an unlocked
                dashboard and a credential that outlives the session. */}
            <input
              ref={inputRef}
              type="password"
              aria-label={t("password.title")}
              className="input mt-4 w-full"
              value={password}
              autoComplete="current-password"
              placeholder={t("password.placeholder")}
              onChange={(event) => setPassword(event.target.value)}
            />
            {error && (
              <p className="mt-2 flex items-center gap-2 text-sm text-error">
                <i className="fa-solid fa-circle-xmark" />
                {error}
              </p>
            )}
            <p className="mt-2 text-xs text-base-content/50">
              {t("password.onceHint")}
            </p>

            <div className="modal-action">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => settle(false)}
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                className="btn btn-primary gap-2"
                disabled={busy || !password}
              >
                {busy && (
                  <span className="loading loading-spinner loading-xs" />
                )}
                {t("password.confirm")}
              </button>
            </div>
          </form>
        </div>
        <ModalBackdrop modalRef={modal} onClose={() => settle(false)} />
      </dialog>
    </PasswordGateContext>
  );
}

export function usePasswordGate() {
  const value = useContext(PasswordGateContext);
  if (!value) {
    throw new Error(
      "usePasswordGate must be used inside <PasswordGateProvider>",
    );
  }
  return value;
}

/**
 * Called when the server says a confirmation is needed after all — a grant
 * that expired, or a hint that outlived its cookie. Clearing the hint means
 * the next attempt prompts instead of failing again.
 */
export function clearPasswordHint() {
  writeHint(false);
}
