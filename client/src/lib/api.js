const INTERNAL_HEADER = { "X-Requested-With": "wa-scheduler-spa" };

function readCookie(name) {
  const prefix = `${name}=`;
  return (
    document.cookie
      .split("; ")
      .find((cookie) => cookie.startsWith(prefix))
      ?.slice(prefix.length) || ""
  );
}

async function getCsrfToken(signal) {
  const existing = readCookie("XSRF-TOKEN");
  if (existing) return decodeURIComponent(existing);
  const response = await fetch("/api/auth/csrf", {
    credentials: "same-origin",
    headers: INTERNAL_HEADER,
    signal,
  });
  const token = decodeURIComponent(readCookie("XSRF-TOKEN"));
  if (!response.ok || !token)
    throw new Error("Could not initialize security token");
  return token;
}

function controlledRequest(externalSignal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  const abortFromCaller = () => controller.abort(externalSignal?.reason);
  if (externalSignal?.aborted) abortFromCaller();
  else
    externalSignal?.addEventListener("abort", abortFromCaller, { once: true });

  const timeout =
    timeoutMs > 0
      ? window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  return {
    signal: controller.signal,
    didTimeOut: () => timedOut,
    cleanup() {
      if (timeout !== null) window.clearTimeout(timeout);
      externalSignal?.removeEventListener("abort", abortFromCaller);
    },
  };
}

/**
 * Whether a rejection is this request being cancelled rather than failing.
 *
 * A superseded search or an unmounted component aborts in flight; showing the
 * user "The operation was aborted" for that is worse than showing nothing.
 *
 * @param {unknown} error
 * @returns {boolean}
 */
export function isAbortError(error) {
  return (
    error?.name === "AbortError" ||
    error?.name === "TimeoutError" ||
    error?.code === 20
  );
}

export async function api(url, options = {}) {
  const {
    timeoutMs = 60_000,
    signal: externalSignal,
    ...requestOptions
  } = options;
  const method = requestOptions.method?.toUpperCase() || "GET";
  const headers = new Headers(requestOptions.headers);
  const endpoint = url.startsWith("/api/") ? url : `/api${url}`;
  const isExternal = endpoint.startsWith("/api/v1/");
  const request = controlledRequest(externalSignal, timeoutMs);

  try {
    if (!isExternal)
      headers.set("X-Requested-With", INTERNAL_HEADER["X-Requested-With"]);
    if (method !== "GET" && method !== "HEAD" && !isExternal) {
      headers.set("X-CSRF-Token", await getCsrfToken(request.signal));
    }

    return await fetch(endpoint, {
      ...requestOptions,
      credentials: "same-origin",
      headers,
      signal: request.signal,
    });
  } catch (error) {
    if (request.didTimeOut()) {
      throw new Error("Request timed out. Please check your connection.");
    }
    throw error;
  } finally {
    request.cleanup();
  }
}

/**
 * `api()` + JSON parsing + the uniform {success,data,error} envelope handling
 * every page needs: throws on `success:false`, and bounces to the login page
 * on a 401 instead of leaving the caller to render a stuck/broken page.
 */
export async function apiJson(url, options = {}) {
  const response = await api(url, options);

  if (response.status === 401) {
    window.dispatchEvent(new Event("wa:auth-required"));
    throw new Error("Not authenticated");
  }

  const data = await response.json();
  if (!data.success) throw new Error(data.error || "Request failed");
  return data.data;
}
