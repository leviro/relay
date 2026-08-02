import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import AuthLayout from "../components/AuthLayout.jsx";
import { api } from "../lib/api.js";

export default function Login() {
  const navigate = useNavigate();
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
        navigate("/", { replace: true });
      } else {
        setPassword("");
        setError(data.error || "Invalid credentials");
      }
    } catch (loginError) {
      setPassword("");
      setError(loginError.message || "Something went wrong. Please try again.");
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
            <h1 className="text-2xl font-bold sm:text-3xl">WA Scheduler</h1>
            <p className="text-base-content/60 mt-2">Sign in to your account</p>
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
                <span className="label-text">Username</span>
              </label>
              <input
                id="username"
                type="text"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                className="input input-bordered"
                placeholder="Enter username"
                autoComplete="username"
                required
              />
            </div>

            <div className="form-control">
              <label className="label" htmlFor="password">
                <span className="label-text">Password</span>
              </label>
              <input
                id="password"
                ref={passwordInput}
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="input input-bordered"
                placeholder="Enter password"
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
                    Signing in…
                  </span>
                ) : (
                  "Sign In"
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </AuthLayout>
  );
}
