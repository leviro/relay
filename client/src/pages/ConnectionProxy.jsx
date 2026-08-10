import { useEffect, useState } from "react";
import DashboardLayout from "../components/DashboardLayout.jsx";
import { api } from "../lib/api.js";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * The proxy the WhatsApp connection opens through, on its own page.
 *
 * Its own page rather than a card on Settings because the question it answers
 * — "where does my traffic actually come out?" — needs room: the address, a
 * test that reports both public IPs, and the reconnect that applies a change.
 *
 * The server only ever sends back a masked address (password hidden), so the
 * input starts empty and a blank save keeps what is stored; removing is an
 * explicit button.
 */
export default function ConnectionProxy() {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [test, setTest] = useState(null);
  const [result, setResult] = useState(null);

  useEffect(() => {
    api("/settings")
      .then((response) => response.json())
      .then((payload) => {
        if (!payload.success) throw new Error(payload.error);
        setData(payload.data.connectionProxy);
      })
      .catch((err) => setResult({ success: false, message: err.message }));
  }, []);

  async function send(body, message) {
    const response = await api("/settings/proxy", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await response.json();
    if (!payload.success) throw new Error(payload.error);
    setData(payload.data);
    setUrl("");
    // The old reading described a different proxy; keeping it on screen next
    // to the new address would be a lie.
    setTest(null);
    setResult({ success: true, message });
  }

  async function save(event) {
    event.preventDefault();
    if (!url.trim()) return;
    setSaving(true);
    setResult(null);
    try {
      await send({ url }, t("proxy.saved"));
    } catch (err) {
      setResult({ success: false, message: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setRemoving(true);
    setResult(null);
    try {
      await send({ remove: true }, t("proxy.removed"));
    } catch (err) {
      setResult({ success: false, message: err.message });
    } finally {
      setRemoving(false);
    }
  }

  /** Tests the typed address when there is one, otherwise the saved proxy. */
  async function runTest() {
    setTesting(true);
    setResult(null);
    setTest(null);
    try {
      const response = await api("/settings/proxy/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error);
      setTest(payload.data);
    } catch (err) {
      setResult({ success: false, message: err.message });
    } finally {
      setTesting(false);
    }
  }

  async function reconnect() {
    setReconnecting(true);
    setResult(null);
    try {
      const response = await api("/session/reconnect", { method: "POST" });
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error);
      setResult({ success: true, message: t("proxy.reconnecting") });
    } catch (err) {
      setResult({ success: false, message: err.message });
    } finally {
      setReconnecting(false);
    }
  }

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 sm:mb-8">
          <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
            <i className="fa-solid fa-network-wired text-primary" />
            {t("proxy.title")}
          </h1>
          <p className="mt-1 text-base-content/60">{t("proxy.subtitle")}</p>
        </div>

        {!data ? (
          <div className="flex justify-center py-16">
            <span className="loading loading-spinner loading-lg" />
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="card bg-base-100 shadow-xl animate-fade-in-up">
              <div className="card-body">
                <h2 className="card-title text-lg">{t("proxy.setupTitle")}</h2>

                <div className="mt-2 flex items-center gap-3 rounded-box bg-base-200/50 p-3">
                  <i
                    className={`fa-solid ${data.enabled ? "fa-shield-halved text-success" : "fa-globe text-base-content/50"}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {data.enabled ? t("proxy.onLabel") : t("proxy.offLabel")}
                    </p>
                    {data.enabled && (
                      <code
                        dir="ltr"
                        className="block truncate text-xs text-base-content/60"
                      >
                        {data.urlMasked}
                      </code>
                    )}
                  </div>
                  {data.enabled && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm gap-2 text-error"
                      onClick={remove}
                      disabled={removing}
                    >
                      {removing ? (
                        <span className="loading loading-spinner loading-xs" />
                      ) : (
                        <i className="fa-solid fa-xmark" />
                      )}
                      {t("proxy.remove")}
                    </button>
                  )}
                </div>

                <form onSubmit={save} className="mt-3">
                  <label htmlFor="proxy-url" className="label py-1 text-sm">
                    {data.enabled
                      ? t("proxy.changeLabel")
                      : t("proxy.addLabel")}
                  </label>
                  <input
                    autoComplete="off"
                    id="proxy-url"
                    type="text"
                    dir="ltr"
                    className="input w-full font-mono"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    placeholder="socks5://user:pass@host:1080"
                  />
                  <p className="mt-1 text-xs text-base-content/50">
                    {t("proxy.examples")}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm gap-2"
                      disabled={saving || !url.trim()}
                    >
                      {saving ? (
                        <span className="loading loading-spinner loading-xs" />
                      ) : (
                        <i className="fa-solid fa-check" />
                      )}
                      {t("common.save")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm gap-2"
                      onClick={runTest}
                      disabled={testing}
                    >
                      {testing ? (
                        <span className="loading loading-spinner loading-xs" />
                      ) : (
                        <i className="fa-solid fa-vial" />
                      )}
                      {url.trim() ? t("proxy.testTyped") : t("proxy.test")}
                    </button>
                  </div>
                </form>

                {result && (
                  <div
                    className={`alert mt-4 ${result.success ? "alert-success" : "alert-error"}`}
                  >
                    <i
                      className={`fa-solid ${result.success ? "fa-circle-check" : "fa-circle-xmark"}`}
                    />
                    {/* A driver error carries hostnames and ports with no
                        spaces to wrap at, and a daisyUI alert is a grid whose
                        cell will happily be wider than the card. */}
                    <span className="min-w-0 break-words">
                      {result.message}
                    </span>
                  </div>
                )}
              </div>
            </section>

            <section className="card bg-base-100 shadow-xl animate-fade-in-up">
              <div className="card-body">
                <h2 className="card-title text-lg">{t("proxy.checkTitle")}</h2>
                <p className="text-sm text-base-content/60">
                  {t("proxy.checkHint")}
                </p>

                {!test ? (
                  <div className="flex flex-1 flex-col items-center justify-center py-10 text-center text-base-content/50">
                    <i className="fa-solid fa-location-crosshairs mb-3 text-4xl opacity-30" />
                    <p className="text-sm">{t("proxy.checkEmpty")}</p>
                  </div>
                ) : (
                  <TestReport test={test} />
                )}

                <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-base-200 pt-4">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm gap-2"
                    onClick={reconnect}
                    disabled={reconnecting}
                  >
                    {reconnecting ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <i className="fa-solid fa-rotate" />
                    )}
                    {t("proxy.reconnect")}
                  </button>
                  <span className="text-xs text-base-content/50">
                    {t("proxy.applyHint")}
                  </span>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

/**
 * The two readings side by side. Showing the server's own IP next to the
 * proxy's is the whole point: identical numbers mean the traffic is not
 * actually leaving from somewhere else, whatever the settings claim.
 */
function TestReport({ test }) {
  const { t } = useTranslation();

  const verdicts = {
    working: {
      tone: "alert-success",
      icon: "fa-circle-check",
      text: t("proxy.verdictWorking", { ip: test.proxy?.ip }),
    },
    "same-ip": {
      tone: "alert-warning",
      icon: "fa-triangle-exclamation",
      text: t("proxy.verdictSameIp"),
    },
    failed: {
      tone: "alert-error",
      icon: "fa-circle-xmark",
      text: t("proxy.verdictFailed", { error: test.proxy?.error }),
    },
  };
  const verdict = test.configured ? verdicts[test.verdict] : null;

  return (
    <div className="mt-2 space-y-3">
      {verdict ? (
        <div className={`alert ${verdict.tone}`}>
          <i className={`fa-solid ${verdict.icon}`} />
          <span className="min-w-0 break-words">{verdict.text}</span>
        </div>
      ) : (
        <div className="alert">
          <i className="fa-solid fa-circle-info" />
          <span className="min-w-0 break-words">
            {t("proxy.verdictNoProxy")}
          </span>
        </div>
      )}

      <IpRow
        icon="fa-shield-halved"
        tone="text-success"
        label={t("proxy.ipThroughProxy")}
        value={
          test.proxy?.ok
            ? test.proxy.ip
            : (test.proxy?.error ?? t("proxy.none"))
        }
        failed={Boolean(test.proxy) && !test.proxy.ok}
      />
      <IpRow
        icon="fa-server"
        tone="text-base-content/50"
        label={t("proxy.ipDirect")}
        value={
          test.direct?.ok
            ? test.direct.ip
            : (test.direct?.error ?? t("proxy.none"))
        }
        failed={Boolean(test.direct) && !test.direct.ok}
      />
    </div>
  );
}

function IpRow({ icon, tone, label, value, failed }) {
  return (
    <div className="flex items-center gap-3 rounded-box bg-base-200/50 p-3">
      <i className={`fa-solid ${icon} ${tone} shrink-0`} />
      <span className="shrink-0 text-sm text-base-content/70">{label}</span>
      {/* `title` because the value is often a failure message this row can
          only show the head of, and there is nowhere else it is written. */}
      <code
        dir="ltr"
        title={String(value ?? "")}
        className={`ms-auto min-w-0 truncate text-sm font-medium ${failed ? "text-error" : ""}`}
      >
        {value}
      </code>
    </div>
  );
}
