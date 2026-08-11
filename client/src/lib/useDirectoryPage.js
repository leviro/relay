import { useEffect, useState } from "react";
import { api, isAbortError } from "./api.js";

/**
 * One page of a directory, refreshed as the search term changes.
 *
 * The counterpart to `useRecipientSearch` for a picker that shows a list
 * rather than a dropdown — the campaign builder's multi-select, where the
 * search box and the results are separate elements. Same rule either way: the
 * filtering happens where the index is, and the browser holds a page rather
 * than the directory.
 *
 * @param {string} kind see `RECIPIENT_KINDS` on the server
 * @param {string} query the current search box contents
 * @param {{enabled?: boolean, subKind?: string, limit?: number}} [options]
 *   `enabled` is for a picker inside a closed dialog — there is no reason to
 *   query a directory nobody is looking at
 * @returns {{items: object[], loading: boolean}}
 */
export function useDirectoryPage(kind, query, options = {}) {
  const { enabled = true, subKind, limit } = options;
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || !kind) {
      setItems([]);
      return undefined;
    }

    const controller = new AbortController();
    // Debounced, and aborted on every change, so a fast typist's earlier and
    // broader search cannot land after the narrower one and replace it.
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ kind });
        if (query) params.set("q", query);
        if (subKind) params.set("subKind", subKind);
        if (limit) params.set("limit", String(limit));

        const response = await api(`/compose/recipients?${params}`, {
          signal: controller.signal,
        });
        const payload = await response.json();
        if (payload.success) setItems(payload.data.options ?? []);
      } catch (error) {
        // An aborted request is the next keystroke, not a failure. A real one
        // leaves the previous page on screen rather than claiming the
        // directory is empty.
        if (!isAbortError(error)) setItems([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, kind, limit, query, subKind]);

  return { items, loading };
}

export default useDirectoryPage;
