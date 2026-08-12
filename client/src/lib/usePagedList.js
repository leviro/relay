import { useEffect, useMemo, useState } from "react";

/**
 * One page of an already-loaded list.
 *
 * Most of this app's lists arrive whole — the gallery, the contact table, the
 * campaign list — and were then rendered whole. That is fine at twenty rows
 * and unusable at two thousand: the page grows to a scroll bar the height of a
 * pixel, and on a phone "the newest campaign" is forty flicks away. This cuts
 * them into pages without changing where the data comes from.
 *
 * It is **not** a substitute for server-side paging where the payload itself
 * is the problem. `Queue` and `Logs` page on the server because their rows
 * number in the tens of thousands; `services/recipientSearch.js` exists for
 * the same reason on the compose pickers. This is for the lists that are
 * genuinely bounded but still too long to read.
 *
 * Two behaviours that a hand-rolled `slice` in each page keeps getting wrong:
 *
 * - **The page is clamped, not remembered.** Typing into a search box while on
 *   page 6 of 9 leaves one result and page 6 of 1 — an empty screen with rows
 *   that do exist. The clamp below pulls it back into range on the render the
 *   list changes, so a narrowing search always shows its results.
 * - **A page that is not the first resets when the list identity changes.**
 *   Deleting the last row of the last page should not strand the operator on
 *   an empty page either, and that is the same clamp.
 *
 * @template T
 * @param {T[]} items the full, already-filtered list
 * @param {number} [pageSize]
 * @returns {{
 *   visible: T[], page: number, pageCount: number, total: number,
 *   from: number, to: number, setPage: (page: number) => void,
 * }} `from`/`to` are 1-based and inclusive, for "showing 21–40 of 137"
 */
export default function usePagedList(items, pageSize = 20) {
  const [page, setPage] = useState(1);
  const list = useMemo(() => (Array.isArray(items) ? items : []), [items]);
  const total = list.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  // Clamped in an effect rather than during render so the value the caller
  // sees and the value stored agree — a render-time `Math.min` leaves the
  // stored page out of range and the next change jumps somewhere unexpected.
  useEffect(() => {
    setPage((current) => Math.min(Math.max(1, current), pageCount));
  }, [pageCount]);

  const safePage = Math.min(Math.max(1, page), pageCount);
  const start = (safePage - 1) * pageSize;
  const visible = useMemo(
    () => list.slice(start, start + pageSize),
    [list, start, pageSize],
  );

  return {
    visible,
    page: safePage,
    pageCount,
    total,
    from: total === 0 ? 0 : start + 1,
    to: Math.min(start + pageSize, total),
    setPage,
  };
}
