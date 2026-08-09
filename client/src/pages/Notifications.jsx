import { useEffect, useState } from "react";
import DashboardLayout from "../components/DashboardLayout.jsx";
import { useToast } from "../components/Toast.jsx";
import { api, apiJson } from "../lib/api.js";
import { useTranslation } from "../lib/i18n.jsx";
import {
  permissionState,
  requestPermission,
  startPush,
} from "../lib/notifications.js";

/**
 * The Firebase console shows `firebaseConfig` as a JavaScript object literal —
 * unquoted keys, trailing commas, sometimes `const firebaseConfig =` still
 * attached. Demanding strict JSON would mean asking the operator to hand-edit
 * the thing they just copied, so the common shapes are accepted and only the
 * keys that matter are kept.
 *
 * @param {string} raw
 * @returns {object}
 */
function parseWebConfig(raw) {
  const text = String(raw)
    .replace(/^\s*(?:const|let|var)\s+\w+\s*=\s*/, "")
    .replace(/;\s*$/, "")
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Quote bare keys, drop trailing commas, normalise single quotes.
    const repaired = text
      .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
      .replace(/'/g, '"')
      .replace(/,(\s*[}\]])/g, "$1");
    parsed = JSON.parse(repaired);
  }

  if (!parsed?.apiKey || !parsed?.projectId) {
    throw new Error("Missing apiKey or projectId");
  }
  const { apiKey, authDomain, projectId, messagingSenderId, appId } = parsed;
  return { apiKey, authDomain, projectId, messagingSenderId, appId };
}

/**
 * Notification settings: what to be told about, whether the browser may show
 * desktop popups, and — optionally — a Firebase project so notifications also
 * arrive with every tab closed.
 *
 * The page is deliberately explicit that the three layers are independent.
 * Declining popups or skipping Firebase costs nothing but those layers; the
 * bell counter in the header is always right.
 */
export default function Notifications() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [data, setData] = useState(null);
  const [permission, setPermission] = useState(permissionState());
  const [saving, setSaving] = useState(false);
  const [pushForm, setPushForm] = useState({
    serviceAccount: "",
    webConfig: "",
    vapidKey: "",
  });
  const [pushSaving, setPushSaving] = useState(false);
  const [pushError, setPushError] = useState(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  useEffect(() => {
    apiJson("/notifications/settings")
      .then(setData)
      .catch((err) => notify(err.message, "error"));
  }, [notify]);

  async function toggleType(type, value) {
    const types = { ...data.types, [type]: value };
    setData((current) => ({ ...current, types }));
    setSaving(true);
    try {
      const response = await api("/notifications/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ types }),
      });
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSaving(false);
    }
  }

  /**
   * Takes the two blobs Firebase actually gives you — the service-account JSON
   * file and the `firebaseConfig` object from the console — rather than nine
   * separate fields to transcribe. Parsed here so a typo is caught before it
   * reaches the server as a half-configured project.
   */
  async function savePush(event) {
    event.preventDefault();
    setPushError(null);

    let account;
    let web;
    try {
      account = JSON.parse(pushForm.serviceAccount);
    } catch {
      setPushError(t("notifications.pushBadServiceAccount"));
      return;
    }
    try {
      web = parseWebConfig(pushForm.webConfig);
    } catch {
      setPushError(t("notifications.pushBadWebConfig"));
      return;
    }
    if (!account.project_id || !account.client_email || !account.private_key) {
      setPushError(t("notifications.pushBadServiceAccount"));
      return;
    }

    setPushSaving(true);
    try {
      const response = await api("/notifications/push", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: true,
          projectId: account.project_id,
          clientEmail: account.client_email,
          privateKey: account.private_key,
          vapidKey: pushForm.vapidKey.trim(),
          webConfig: web,
        }),
      });
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error);
      notify(t("notifications.pushSaved"), "success");
      setPushForm({ serviceAccount: "", webConfig: "", vapidKey: "" });
      const fresh = await apiJson("/notifications/settings");
      setData(fresh);
      void startPush(fresh.push);
    } catch (err) {
      setPushError(err.message);
    } finally {
      setPushSaving(false);
    }
  }

  async function runTestPush() {
    setTesting(true);
    setTestResult(null);
    try {
      const response = await api("/notifications/push/test", {
        method: "POST",
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      setTestResult(result.data);
    } catch (error) {
      notify(error.message || t("notifications.pushTestFailed"), "error");
    } finally {
      setTesting(false);
    }
  }

  async function disablePush() {
    try {
      const response = await api("/notifications/push", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error);
      notify(t("notifications.pushDisabled"), "success");
      setData(await apiJson("/notifications/settings"));
    } catch (err) {
      notify(err.message, "error");
    }
  }

  async function enablePopups() {
    const result = await requestPermission();
    setPermission(result);
    if (result === "granted") {
      notify(t("notifications.permissionGranted"), "success");
      // Now that permission exists, this browser can also register for push —
      // if the operator configured a project.
      void startPush(data?.push);
    } else if (result === "denied") {
      notify(t("notifications.permissionDenied"), "warning");
    }
  }

  if (!data) {
    return (
      <DashboardLayout>
        <div className="flex justify-center py-16">
          <span className="loading loading-spinner loading-lg" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 sm:mb-8">
          <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
            <i className="fa-regular fa-bell text-primary" />
            {t("notifications.settingsTitle")}
          </h1>
          <p className="mt-1 text-base-content/60">
            {t("notifications.settingsSubtitle")}
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="card bg-base-100 shadow-xl animate-fade-in-up">
            <div className="card-body">
              <h2 className="card-title text-lg">
                {t("notifications.popupsTitle")}
              </h2>
              <p className="text-sm text-base-content/60">
                {t("notifications.popupsHint")}
              </p>

              <div className="mt-3 flex items-center gap-3 rounded-box bg-base-200/50 p-3">
                <i
                  className={`fa-solid ${
                    permission === "granted"
                      ? "fa-circle-check text-success"
                      : permission === "denied"
                        ? "fa-circle-xmark text-error"
                        : "fa-circle-question text-base-content/50"
                  }`}
                />
                <p className="min-w-0 flex-1 text-sm">
                  {t(`notifications.permission.${permission}`, {
                    defaultValue: permission,
                  })}
                </p>
                {permission === "default" && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={enablePopups}
                  >
                    {t("notifications.enablePopups")}
                  </button>
                )}
              </div>

              {permission === "denied" && (
                <p className="mt-2 text-xs text-base-content/50">
                  {t("notifications.deniedHint")}
                </p>
              )}
              <p className="mt-2 text-xs text-base-content/50">
                {t("notifications.counterAlways")}
              </p>
            </div>
          </section>

          <section className="card bg-base-100 shadow-xl animate-fade-in-up">
            <div className="card-body">
              <h2 className="card-title text-lg">
                {t("notifications.pushTitle")}
              </h2>
              <p className="text-sm text-base-content/60">
                {t("notifications.pushHint")}
              </p>

              <div className="mt-3 flex items-center gap-3 rounded-box bg-base-200/50 p-3">
                <i
                  className={`fa-solid ${data.push.enabled ? "fa-cloud text-success" : "fa-cloud-arrow-up text-base-content/50"}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {data.push.enabled
                      ? t("notifications.pushOn")
                      : t("notifications.pushOff")}
                  </p>
                  {data.push.enabled && (
                    <>
                      <code
                        dir="ltr"
                        className="block truncate text-xs text-base-content/60"
                      >
                        {data.push.projectId}
                      </code>
                      <p className="text-xs text-base-content/60">
                        {t("notifications.pushDevices", {
                          count: data.push.deviceCount,
                        })}
                      </p>
                    </>
                  )}
                </div>
                {data.push.enabled && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm gap-2 text-error"
                    onClick={disablePush}
                  >
                    <i className="fa-solid fa-xmark" />
                    {t("notifications.pushDisable")}
                  </button>
                )}
              </div>

              {/* The one place a push result is reported. Everywhere else it is
                  fire-and-forget by design, so a rejected message is invisible
                  — "it is set up and nothing arrives" had no answer short of
                  reading the server log. */}
              {data.push.enabled && (
                <div className="mt-2 space-y-2">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm gap-2"
                    onClick={runTestPush}
                    disabled={testing}
                  >
                    {testing ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <i className="fa-solid fa-paper-plane" />
                    )}
                    {t("notifications.pushTest")}
                  </button>
                  {testResult && (
                    <div
                      className={`alert alert-sm ${testResult.sent > 0 ? "alert-success" : "alert-error"} text-sm`}
                      role="status"
                    >
                      <i
                        className={`fa-solid ${testResult.sent > 0 ? "fa-circle-check" : "fa-circle-xmark"}`}
                      />
                      <span>
                        {t("notifications.pushTestResult", {
                          sent: testResult.sent,
                          total: testResult.tokens,
                        })}
                        {testResult.failures?.length > 0 && (
                          <span className="block break-words opacity-80">
                            {testResult.failures[0].reason}
                          </span>
                        )}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Two paste boxes rather than nine fields: these are exactly the
                  blobs the Firebase console hands over. */}
              <form onSubmit={savePush} className="mt-3 space-y-3">
                <div>
                  <label
                    htmlFor="fcm-service-account"
                    className="label py-1 text-sm"
                  >
                    {t("notifications.pushServiceAccount")}
                  </label>
                  <textarea
                    id="fcm-service-account"
                    dir="ltr"
                    rows={3}
                    className="textarea w-full font-mono text-xs"
                    placeholder='{"project_id": "...", "client_email": "...", "private_key": "-----BEGIN PRIVATE KEY-----..."}'
                    value={pushForm.serviceAccount}
                    onChange={(event) =>
                      setPushForm({
                        ...pushForm,
                        serviceAccount: event.target.value,
                      })
                    }
                  />
                  <p className="mt-1 text-xs text-base-content/50">
                    {t("notifications.pushServiceAccountHint")}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="fcm-web-config"
                    className="label py-1 text-sm"
                  >
                    {t("notifications.pushWebConfig")}
                  </label>
                  <textarea
                    id="fcm-web-config"
                    dir="ltr"
                    rows={3}
                    className="textarea w-full font-mono text-xs"
                    placeholder='{ apiKey: "...", authDomain: "...", projectId: "...", messagingSenderId: "...", appId: "..." }'
                    value={pushForm.webConfig}
                    onChange={(event) =>
                      setPushForm({
                        ...pushForm,
                        webConfig: event.target.value,
                      })
                    }
                  />
                  <p className="mt-1 text-xs text-base-content/50">
                    {t("notifications.pushWebConfigHint")}
                  </p>
                </div>

                <div>
                  <label htmlFor="fcm-vapid" className="label py-1 text-sm">
                    {t("notifications.pushVapid")}
                  </label>
                  <input
                    autoComplete="off"
                    id="fcm-vapid"
                    type="text"
                    dir="ltr"
                    className="input w-full font-mono text-xs"
                    placeholder="B..."
                    value={pushForm.vapidKey}
                    onChange={(event) =>
                      setPushForm({
                        ...pushForm,
                        vapidKey: event.target.value,
                      })
                    }
                  />
                  <p className="mt-1 text-xs text-base-content/50">
                    {t("notifications.pushVapidHint")}
                  </p>
                </div>

                {pushError && (
                  <p className="flex items-center gap-2 text-sm text-error">
                    <i className="fa-solid fa-circle-xmark" />
                    {pushError}
                  </p>
                )}

                <button
                  type="submit"
                  className="btn btn-primary btn-sm gap-2"
                  disabled={
                    pushSaving ||
                    !pushForm.serviceAccount.trim() ||
                    !pushForm.webConfig.trim() ||
                    !pushForm.vapidKey.trim()
                  }
                >
                  {pushSaving ? (
                    <span className="loading loading-spinner loading-xs" />
                  ) : (
                    <i className="fa-solid fa-check" />
                  )}
                  {t("common.save")}
                </button>
              </form>

              <p className="mt-2 text-xs text-base-content/50">
                {t("notifications.pushSetupHint")}
              </p>
            </div>
          </section>

          <section className="card bg-base-100 shadow-xl animate-fade-in-up lg:col-span-2">
            <div className="card-body">
              <h2 className="card-title text-lg">
                {t("notifications.typesTitle")}
              </h2>
              <p className="text-sm text-base-content/60">
                {t("notifications.typesHint")}
              </p>

              <div className="mt-4 grid gap-6 md:grid-cols-2">
                {data.groups.map((group) => (
                  <div key={group.key}>
                    <h3 className="mb-2 text-sm font-semibold text-base-content/70">
                      {t(`notifications.group.${group.key}`)}
                    </h3>
                    <div className="space-y-1">
                      {group.types.map((type) => (
                        <label
                          key={type}
                          className="flex cursor-pointer items-center gap-3 rounded-box px-2 py-2 hover:bg-base-200/50"
                        >
                          <input
                            type="checkbox"
                            className="toggle toggle-primary toggle-sm"
                            checked={Boolean(data.types[type])}
                            disabled={saving}
                            onChange={(event) =>
                              toggleType(type, event.target.checked)
                            }
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm">
                              {t(`notificationType.${type}`, {
                                defaultValue: type,
                              })}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 border-t border-base-200 pt-4">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm gap-2 text-error"
                  onClick={async () => {
                    try {
                      await api("/notifications", { method: "DELETE" });
                      notify(t("notifications.cleared"), "success");
                    } catch (err) {
                      notify(err.message, "error");
                    }
                  }}
                >
                  <i className="fa-solid fa-trash" />
                  {t("notifications.clearAll")}
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </DashboardLayout>
  );
}
