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
                    <p className="text-xs text-base-content/60">
                      {t("notifications.pushDevices", {
                        count: data.push.deviceCount,
                      })}
                    </p>
                  )}
                </div>
              </div>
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
