import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { formatBytes } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { partitionShareFiles, shareText } from "../lib/shareImport.js";
import {
  discardShare,
  isShareStorageAvailable,
  pruneShares,
  readShare,
  rememberPendingShare,
  SHARE_MAX_FILES,
} from "../lib/shareInbox.js";
import { fetchUploadLimits } from "../lib/uploadLimits.js";

/**
 * Where a share from the OS lands.
 *
 * The service worker has already parked the payload; this page reads it back,
 * says what it found, and asks where it should go. It deliberately does **not**
 * send anything: a share is "here is a photo", not "send this photo to
 * someone", and the app has no way to know the recipient. Auto-sending on a
 * share would be the single most damaging thing this feature could do.
 *
 * The chooser only appears when there is a choice. A share of plain text has
 * nowhere to go but Compose, so it goes there directly rather than making the
 * operator confirm the only option.
 */

/** Only these are worth drawing a thumbnail for. */
function isPreviewable(type) {
  return type.startsWith("image/");
}

function iconFor(type) {
  if (type.startsWith("image/")) return "fa-image";
  if (type.startsWith("video/")) return "fa-film";
  if (type.startsWith("audio/")) return "fa-music";
  if (type === "application/pdf") return "fa-file-pdf";
  return "fa-file-lines";
}

export default function Share() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const id = searchParams.get("id") || "";
  const errorParam = searchParams.get("error") || "";

  const [status, setStatus] = useState("loading");
  const [payload, setPayload] = useState(null);
  const [checked, setChecked] = useState([]);
  const [limits, setLimits] = useState(null);
  const previewUrls = useRef([]);

  // Remembered before anything is fetched: the first request may well be the
  // one that discovers the session has expired, and the redirect to the login
  // page must not be what loses the share.
  useEffect(() => {
    if (id) rememberPendingShare(id);
  }, [id]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (errorParam) {
        const known = ["unavailable", "toolarge"];
        setStatus(known.includes(errorParam) ? errorParam : "unreadable");
        return;
      }
      if (!id || !isShareStorageAvailable()) {
        setStatus("expired");
        return;
      }

      try {
        // Anything left over from an abandoned share goes now, whether or not
        // this one works out.
        await pruneShares();
        const share = await readShare(id);
        if (cancelled) return;
        if (!share) {
          setStatus("expired");
          return;
        }

        const uploadLimits = await fetchUploadLimits().catch(() => null);
        if (cancelled) return;
        setLimits(uploadLimits);

        const { accepted: ok, rejected: no } = await partitionShareFiles(
          share.files,
          uploadLimits,
        );
        if (cancelled) return;

        setPayload(share);
        setChecked([...ok, ...no]);
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("unreadable");
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [id, errorParam]);

  const accepted = useMemo(() => checked.filter((row) => row.ok), [checked]);
  const rejected = useMemo(() => checked.filter((row) => !row.ok), [checked]);

  /** Exactly what Compose would receive, worked out the same way it does. */
  const sharedText = useMemo(() => shareText(payload), [payload]);

  // Object URLs are created in an effect rather than a memo so every one of
  // them has a matching revoke, including under StrictMode's double render.
  const [previews, setPreviews] = useState({});
  useEffect(() => {
    const urls = {};
    for (const row of accepted) {
      if (isPreviewable(row.type))
        urls[row.uid] = URL.createObjectURL(row.file);
    }
    previewUrls.current = Object.values(urls);
    setPreviews(urls);
    return () => {
      for (const url of previewUrls.current) URL.revokeObjectURL(url);
      previewUrls.current = [];
    };
  }, [accepted]);

  const canCompose = status === "ready" && (accepted.length > 0 || sharedText);
  const canGallery = status === "ready" && accepted.length > 0;

  const openCompose = useCallback(() => {
    navigate(`/compose?share=${encodeURIComponent(id)}`, { replace: true });
  }, [id, navigate]);

  const openGallery = useCallback(() => {
    navigate(`/gallery?share=${encodeURIComponent(id)}`, { replace: true });
  }, [id, navigate]);

  // Only one destination makes sense for a text-only share, so it is not a
  // choice — it is the answer.
  useEffect(() => {
    if (status === "ready" && canCompose && !canGallery) openCompose();
  }, [status, canCompose, canGallery, openCompose]);

  // Nothing survived validation and there was no text either: there is no
  // destination, so say why rather than offering a dead button.
  useEffect(() => {
    if (status === "ready" && !canCompose && !canGallery) setStatus("empty");
  }, [status, canCompose, canGallery]);

  function reasonFor(row) {
    if (row.reason === "size") {
      return t("share.reason.size", {
        size: formatBytes(row.file.size),
        limit: formatBytes(limits?.maxFileSize ?? 0),
      });
    }
    if (row.reason === "type") {
      if (row.mismatch) {
        return t("share.reason.mismatch", {
          declared: row.declaredType || t("share.reason.noType"),
          actual: row.type,
        });
      }
      return t("share.reason.type", {
        type: row.type || t("share.reason.noType"),
      });
    }
    return t("share.reason.empty");
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("share.title")}</h1>
        <p className="text-base-content/60 mt-1">{t("share.subtitle")}</p>
      </div>

      {status === "loading" && (
        <div className="card border border-base-300 bg-base-100">
          <div className="card-body flex-row items-center gap-3">
            <span className="loading loading-spinner loading-md" />
            <span>{t("share.loading")}</span>
          </div>
        </div>
      )}

      {["expired", "unreadable", "unavailable", "toolarge", "empty"].includes(
        status,
      ) && (
        <div className="card border border-base-300 bg-base-100">
          <div className="card-body items-start gap-3">
            <div className="alert alert-warning" role="status">
              <i className="fa-solid fa-triangle-exclamation" />
              <span>{t(`share.error.${status}`)}</span>
            </div>
            {status === "empty" && rejected.length > 0 && (
              <ul className="space-y-2 w-full">
                {rejected.map((row) => (
                  <li key={row.uid} className="text-sm text-base-content/70">
                    <span className="font-medium">{row.file.name}</span> —{" "}
                    {reasonFor(row)}
                  </li>
                ))}
              </ul>
            )}
            <Link to="/" className="btn btn-primary btn-sm">
              <i className="fa-solid fa-house" />
              {t("share.backHome")}
            </Link>
          </div>
        </div>
      )}

      {status === "ready" && (
        <>
          <div className="card border border-base-300 bg-base-100">
            <div className="card-body gap-4">
              <h2 className="card-title text-base">{t("share.summary")}</h2>

              {sharedText && (
                <div>
                  <div className="text-xs uppercase text-base-content/50 mb-1">
                    {t("share.sharedText")}
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm bg-base-200 rounded-lg p-3">
                    {sharedText}
                  </p>
                </div>
              )}

              {accepted.length > 0 && (
                <div>
                  <div className="text-xs uppercase text-base-content/50 mb-2">
                    {t("share.files", { count: accepted.length })}
                  </div>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {accepted.map((row) => (
                      <li
                        key={row.uid}
                        className="flex items-center gap-3 rounded-lg border border-base-300 p-2"
                      >
                        {previews[row.uid] ? (
                          <img
                            src={previews[row.uid]}
                            alt=""
                            className="h-12 w-12 rounded object-cover"
                          />
                        ) : (
                          <span className="flex h-12 w-12 items-center justify-center rounded bg-base-200">
                            <i
                              className={`fa-solid ${iconFor(row.type)} text-lg`}
                            />
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">
                            {row.file.name}
                          </span>
                          <span
                            className="block text-xs text-base-content/60"
                            dir="ltr"
                          >
                            {row.type} · {formatBytes(row.file.size)}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {payload?.droppedFiles > 0 && (
                <div className="alert alert-warning" role="status">
                  <i className="fa-solid fa-circle-exclamation" />
                  <span>
                    {t("share.tooMany", {
                      count: payload.droppedFiles,
                      limit: SHARE_MAX_FILES,
                    })}
                  </span>
                </div>
              )}

              {rejected.length > 0 && (
                <div className="alert alert-warning items-start" role="status">
                  <i className="fa-solid fa-circle-exclamation mt-1" />
                  <div>
                    <div className="font-medium">
                      {t("share.skipped", { count: rejected.length })}
                    </div>
                    <ul className="mt-1 space-y-1 text-sm">
                      {rejected.map((row) => (
                        <li key={row.uid}>
                          <span className="font-medium">{row.file.name}</span> —{" "}
                          {reasonFor(row)}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="card border border-base-300 bg-base-100">
            <div className="card-body gap-4">
              <h2 className="card-title text-base">{t("share.chooseTitle")}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  className="btn btn-primary h-auto justify-start gap-3 py-4 text-start"
                  onClick={openCompose}
                  disabled={!canCompose}
                >
                  <i className="fa-solid fa-pen-to-square text-xl" />
                  <span>
                    <span className="block font-semibold">
                      {t("share.compose")}
                    </span>
                    <span className="block text-xs font-normal opacity-80">
                      {t("share.composeHint")}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline h-auto justify-start gap-3 py-4 text-start"
                  onClick={openGallery}
                  disabled={!canGallery}
                >
                  <i className="fa-solid fa-images text-xl" />
                  <span>
                    <span className="block font-semibold">
                      {t("share.gallery")}
                    </span>
                    <span className="block text-xs font-normal opacity-80">
                      {t("share.galleryHint")}
                    </span>
                  </span>
                </button>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm self-start"
                onClick={async () => {
                  await discardShare(id);
                  navigate("/", { replace: true });
                }}
              >
                <i className="fa-solid fa-trash-can" />
                {t("share.discard")}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
