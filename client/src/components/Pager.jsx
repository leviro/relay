import { formatCount } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * Previous / next, and where you are.
 *
 * Deliberately not a numbered strip. A page-number row is the thing that
 * wraps to three lines on a phone at nine pages and is unusable at ninety —
 * which is precisely the situation that makes paging necessary in the first
 * place. Two buttons and a count fit at any width and answer the only two
 * questions an operator has: how much is there, and am I at the end.
 *
 * It renders nothing at all for a single page. A pager under a list of six
 * rows is noise that says "there might be more" when there is not.
 *
 * The chevrons are logical (`fa-chevron-left`/`right` flipped by `rtl:`)
 * because "previous" is on the right in Arabic, and an arrow that points the
 * wrong way is worse than no arrow.
 *
 * @param {object} props
 * @param {number} props.page 1-based
 * @param {number} props.pageCount
 * @param {number} props.total
 * @param {number} props.from 1-based, inclusive
 * @param {number} props.to 1-based, inclusive
 * @param {(page: number) => void} props.onChange
 * @param {string} [props.className]
 */
export default function Pager({
  page,
  pageCount,
  total,
  from,
  to,
  onChange,
  className = "",
}) {
  const { t } = useTranslation();
  if (pageCount <= 1) return null;

  return (
    <nav
      aria-label={t("pager.label")}
      className={`mt-4 flex flex-wrap items-center justify-between gap-3 ${className}`}
    >
      {/* LTR-pinned: "21–40 of 137" is three numbers and two separators, and
          bidi reordering turns it into something that reads as a different
          range entirely. */}
      <p className="text-sm text-base-content/60" dir="ltr">
        {t("pager.range", {
          from: formatCount(from),
          to: formatCount(to),
          total: formatCount(total),
        })}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn btn-sm btn-ghost btn-circle"
          onClick={() => onChange(page - 1)}
          disabled={page <= 1}
          aria-label={t("pager.previous")}
        >
          <i className="fa-solid fa-chevron-left rtl:rotate-180" />
        </button>
        {/* Text, not a button. It was a `btn` with the clicks turned off,
            which is a control that says "unavailable" — and next to a
            genuinely disabled Previous on page one, two greyed buttons in a
            row read as a broken pager rather than as "you are on page 1 of
            5". Nothing here is pressable, so nothing here is button-shaped.
            LTR-pinned for the same reason as the range beside it. */}
        <span
          dir="ltr"
          aria-live="polite"
          className="min-w-16 text-center text-sm font-medium tabular-nums"
        >
          {t("pager.page", {
            page: formatCount(page),
            pages: formatCount(pageCount),
          })}
        </span>
        <button
          type="button"
          className="btn btn-sm btn-ghost btn-circle"
          onClick={() => onChange(page + 1)}
          disabled={page >= pageCount}
          aria-label={t("pager.next")}
        >
          <i className="fa-solid fa-chevron-right rtl:rotate-180" />
        </button>
      </div>
    </nav>
  );
}
