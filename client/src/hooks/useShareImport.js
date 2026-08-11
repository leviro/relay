import { useEffect, useRef } from "react";
import {
  messageTypeForFiles,
  partitionShareFiles,
  shareText,
} from "../lib/shareImport.js";
import {
  clearPendingShare,
  discardShare,
  readShare,
} from "../lib/shareInbox.js";
import { fetchUploadLimits } from "../lib/uploadLimits.js";

/**
 * A share handed over by the operating system, imported into Compose.
 *
 * Only an id travels in the URL; the files themselves are in Cache Storage,
 * parked there by the service worker (see `lib/shareInbox.js`). They are handed
 * to the same code path the file picker uses, so everything downstream —
 * previews, the send, save-to-gallery — treats a shared photo exactly like a
 * picked one.
 *
 * Two orderings are load-bearing and neither is obvious:
 *
 * - **The bucket is deleted only once the files are in state.** An import that
 *   fails half way leaves the share where it was, so reloading retries it
 *   rather than losing the file the OS just handed over.
 * - **The `?share=` parameter is dropped after the import, not before.** Drop
 *   it first and a reload mid-import has nothing left to retry with.
 *
 * @param {object} options
 * @param {string} options.shareId
 * @param {(updater: Function, opts?: object) => void} options.setSearchParams
 * @param {(files: File[]) => void} options.addFiles
 * @param {(type: string) => void} options.setMessageType
 * @param {(text: string) => void} options.setText
 * @param {(caption: string) => void} options.setCaption
 * @param {(message: string, tone: string) => void} options.notify
 * @param {(key: string, values?: object) => string} options.t
 */
export function useShareImport({
  shareId,
  setSearchParams,
  addFiles,
  setMessageType,
  setText,
  setCaption,
  notify,
  t,
}) {
  // Which share this component has already taken. A ref rather than state: it
  // must not cause a render, and it must survive one.
  const consumed = useRef("");

  // biome-ignore lint/correctness/useExhaustiveDependencies: the setters are re-created every render; `shareId` is the real trigger
  useEffect(() => {
    if (!shareId || consumed.current === shareId) return;
    consumed.current = shareId;
    let cancelled = false;

    // Only the one key — the page may grow other parameters, and this runs
    // after the import so a reload does not re-import an already-freed share.
    const dropShareParam = () =>
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("share");
          return next;
        },
        { replace: true },
      );

    (async () => {
      try {
        const share = await readShare(shareId);
        if (cancelled) return;
        if (!share) {
          notify(t("share.error.expired"), "warning");
          dropShareParam();
          return;
        }

        // The server's own limits, not a second allowlist in the browser that
        // would drift the first time an operator edits ALLOWED_MIME_TYPES.
        const limits = await fetchUploadLimits().catch(() => null);
        const { accepted, rejected } = await partitionShareFiles(
          share.files,
          limits,
        );
        if (cancelled) return;

        const sharedText = shareText(share);
        if (accepted.length > 0) {
          // The kind is passed to `addFiles` as well as set on the page:
          // `addFiles` closes over the message type from the render it was
          // created on, so a `setMessageType` in the same tick would still
          // build previews for the previous kind — an imported image share
          // with no thumbnail, and no error anywhere.
          const kind = messageTypeForFiles(accepted.map((row) => row.type));
          setMessageType(kind);
          addFiles(
            accepted.map(({ file }) => file),
            kind,
          );
          if (sharedText) setCaption(sharedText);
          notify(
            t("share.importedFiles", { count: accepted.length }),
            "success",
          );
        } else if (sharedText) {
          setMessageType("text");
          setText(sharedText);
          notify(t("share.importedText"), "success");
        }

        if (rejected.length > 0) {
          notify(t("share.skipped", { count: rejected.length }), "warning");
        }

        await discardShare(shareId);
        clearPendingShare();
        dropShareParam();
      } catch {
        if (cancelled) return;
        notify(t("share.error.unreadable"), "error");
        dropShareParam();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [shareId, setSearchParams, notify, t]);
}

export default useShareImport;
