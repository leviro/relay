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

async function getCsrfToken() {
  const existing = readCookie("XSRF-TOKEN");
  if (existing) return decodeURIComponent(existing);
  await fetch("/api/auth/csrf", {
    credentials: "same-origin",
    headers: INTERNAL_HEADER,
  });
  return decodeURIComponent(readCookie("XSRF-TOKEN"));
}

export async function api(url, options = {}) {
  const method = options.method?.toUpperCase() || "GET";
  const headers = new Headers(options.headers);
  const endpoint = url.startsWith("/api/") ? url : `/api${url}`;
  const isExternal = endpoint.startsWith("/api/v1/");

  if (!isExternal)
    headers.set("X-Requested-With", INTERNAL_HEADER["X-Requested-With"]);
  if (method !== "GET" && method !== "HEAD" && !isExternal) {
    headers.set("X-CSRF-Token", await getCsrfToken());
  }

  return fetch(endpoint, {
    ...options,
    credentials: "same-origin",
    headers,
  });
}

/**
 * `api()` + JSON parsing + the uniform {success,data,error} envelope handling
 * every page needs: throws on `success:false`, and bounces to the login page
 * on a 401 instead of leaving the caller to render a stuck/broken page.
 */
export async function apiJson(url, options = {}) {
  const response = await api(url, options);

  if (response.status === 401) {
    window.location.href = "/auth/login";
    throw new Error("Not authenticated");
  }

  const data = await response.json();
  if (!data.success) throw new Error(data.error || "Request failed");
  return data.data;
}
