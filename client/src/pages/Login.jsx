import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import AuthLayout from "../components/AuthLayout.jsx";
import { api } from "../lib/api.js";
import { useTranslation } from "../lib/i18n.jsx";
import { safeNextPath } from "../lib/nextPath.js";
import { readPendingShare } from "../lib/shareInbox.js";

/**
 * Where a successful login lands.
 *
 * `next` is whatever the app was trying to reach when the session turned out
 * to be expired, sanitised so it can only ever be a path on this origin. A
 * share interrupted by the login is picked up from `sessionStorage` as a
 * second chance — the redirect from the OS may have replaced the URL before
 * anything could record it, and the whole point is that the file is not lost
 * merely because signing in was required.
 *
 * @param {URLSearchParams} searchParams
 * @returns {string}
 */
function destinationAfterLogin(searchParams) {
  const next = safeNextPath(searchParams.get("next"), "");
  if (next) return next;
  const pendingShare = readPendingShare();
  return pendingShare ? `/share?id=${encodeURIComponent(pendingShare)}` : "/";
}

export default function Login() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const passwordInput = useRef(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function login(event) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);
    let authenticated = false;

    try {
      const response = await api("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
        timeoutMs: 15_000,
      });
      const data = await response.json();

      if (data.success) {
        authenticated = true;
        setPassword("");
        // Lets the socket try again: it stops attempting once the server has
        // said this browser has no session (see `lib/socket.js`).
        window.dispatchEvent(new Event("wa:auth-restored"));
        navigate(destinationAfterLogin(searchParams), { replace: true });
      } else {
        setPassword("");
        setError(data.error || t("login.invalidCredentials"));
      }
    } catch (loginError) {
      setPassword("");
      setError(loginError.message || t("common.genericError"));
    } finally {
      setLoading(false);
      if (!authenticated) {
        window.requestAnimationFrame(() => passwordInput.current?.focus());
      }
    }
  }

  return (
    <AuthLayout>
      <div className="card w-full max-w-md border border-base-300 bg-base-100 shadow-xl">
        <div className="card-body p-5 sm:p-8">
          <div className="text-center mb-6">
            <img
              src="/images/pwa-icon.svg"
              alt=""
              className="mx-auto mb-4 h-14 w-14 rounded-2xl shadow-md"
            />
            <h1 className="text-2xl font-bold sm:text-3xl">
              {t("login.title")}
            </h1>
            <p className="text-base-content/60 mt-2">{t("login.subtitle")}</p>
          </div>

          {error && (
            <div
              className="alert alert-error mb-4"
              role="alert"
              aria-live="assertive"
            >
              <i className="fa-solid fa-circle-xmark" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={login} className="space-y-4" aria-busy={loading}>
            <div className="form-control">
              <label className="label" htmlFor="username">
                <span>{t("login.username")}</span>
              </label>
              <input
                id="username"
                type="text"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                className="input "
                placeholder={t("login.usernamePlaceholder")}
                autoComplete="username"
                required
              />
            </div>

            <div className="form-control">
              <label className="label" htmlFor="password">
                <span>{t("login.password")}</span>
              </label>
              <input
                id="password"
                ref={passwordInput}
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="input "
                placeholder={t("login.passwordPlaceholder")}
                autoComplete="current-password"
                required
              />
            </div>

            <div className="form-control mt-2">
              <button
                type="submit"
                className="btn btn-primary w-full"
                disabled={loading}
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <span className="loading loading-spinner loading-sm" />
                    {t("login.signingIn")}
                  </span>
                ) : (
                  t("login.signIn")
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </AuthLayout>
  );
}
