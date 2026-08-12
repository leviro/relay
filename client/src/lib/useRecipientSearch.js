import { useCallback } from "react";
import { api } from "./api.js";

/**
 * Searching a directory on the server instead of in this tab.
 *
 * Every recipient picker used to be handed the whole directory — every
 * contact, every group, every channel — and filtered it in JavaScript as the
 * operator typed. That is fine at a few hundred rows and is a growing tax on
 * page load, memory and first paint at a few thousand, all of it paid to
 * render one line.
 *
 * The hook returns a function shaped for `SearchableSelect`'s `onSearch`: give
 * it what was typed, get back options. Nothing is cached here on purpose — the
 * directory is written by a background sync, and a picker showing a name the
 * account no longer has is worse than one round trip per keystroke burst.
 *
 * @param {"contact"|"group"|"channel"|"telegram_chat"|"telegram_user_chat"} kind
 * @returns {(query: string, options?: {signal?: AbortSignal}) => Promise<{value: string, label: string, meta: string|null}[]>}
 */
export function useRecipientSearch(kind) {
  return useCallback(
    async (query, { signal } = {}) => {
      const params = new URLSearchParams({ kind });
      if (query) params.set("q", query);

      const response = await api(`/compose/recipients?${params}`, { signal });
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error);
      return payload.data.options ?? [];
    },
    [kind],
  );
}

export default useRecipientSearch;
