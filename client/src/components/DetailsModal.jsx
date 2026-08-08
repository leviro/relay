import { useTranslation } from "../lib/i18n.jsx";
import ModalBackdrop from "./ModalBackdrop.jsx";
import { useToast } from "./Toast.jsx";

/**
 * The row-details kit: one vocabulary for "click a row, see everything".
 *
 * Every table in the app shows two or three columns of a record that has ten
 * fields — the rest (full text, errors, technical ids, timestamps) used to be
 * simply unreachable. Each page now opens one of these dialogs from a row
 * click, built from the same three pieces so the pattern reads identically
 * everywhere:
 *
 * - `DetailsDialog` — the dialog shell with title, actions row and backdrop.
 * - `DetailRow`     — a labelled identifier with an optional copy button.
 * - `DetailFacts`   — a label/value grid that skips empty values.
 *
 * `rowClickProps` is the other half: it makes a `<tr>` (or a card) open the
 * dialog without stealing clicks from the controls inside it.
 */

/**
 * Copy with feedback. A hook rather than a helper because the toast and the
 * translator both live in context.
 *
 * @returns {(value: string) => Promise<void>}
 */
export function useCopy() {
  const { t } = useTranslation();
  const { notify } = useToast();
  return async (value) => {
    try {
      await navigator.clipboard.writeText(String(value));
      notify(t("details.copied"), "success");
    } catch {
      // Clipboard access needs a secure context; over plain http on a LAN the
      // only honest answer is to say it did not happen.
      notify(t("details.copyFailed"), "error");
    }
  };
}

/**
 * Props that make a row open its details without breaking the controls in it.
 *
 * The guard is on the *target*: a click that lands on (or inside) a button,
 * input, label or link belongs to that control — the toggle keeps toggling,
 * the menu keeps opening — and anywhere else on the row means "show me this
 * record". Keyboard users get the same via Enter/Space on the focused row.
 *
 * @param {() => void} open
 * @returns {object} spread onto the row element
 */
export function rowClickProps(open) {
  return {
    tabIndex: 0,
    onClick: (event) => {
      if (event.target.closest("button, input, label, a, [role='menu']")) {
        return;
      }
      open();
    },
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget) return;
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      open();
    },
  };
}

/** The row classes that advertise the click affordance. */
export const CLICKABLE_ROW_CLASS =
  "cursor-pointer transition-colors hover:bg-base-200/40";

/**
 * @param {object} props
 * @param {import("react").RefObject} props.modalRef
 * @param {string} props.title
 * @param {string} [props.icon]
 * @param {import("react").ReactNode} [props.actions] extra buttons before Close
 * @param {import("react").ReactNode} props.children
 */
export function DetailsDialog({ modalRef, title, icon, actions, children }) {
  const { t } = useTranslation();
  return (
    <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
      <div className="modal-box max-w-lg">
        <h3 className="flex items-center gap-2 text-lg font-bold">
          {icon && <i className={`fa-solid ${icon} text-primary`} />}
          {title}
        </h3>

        <div className="mt-4 space-y-3">{children}</div>

        <div className="modal-action">
          {actions}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => modalRef.current?.close()}
          >
            {t("common.close")}
          </button>
        </div>
      </div>
      <ModalBackdrop />
    </dialog>
  );
}

/**
 * One labelled identifier with its copy button. The value is LTR always —
 * phone numbers, JIDs, urls and ids are unreadable when bidi-reordered.
 *
 * @param {{label: string, value: string|null|undefined, copyable?: boolean}} props
 */
export function DetailRow({ label, value, copyable = true }) {
  const { t } = useTranslation();
  const copy = useCopy();
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="flex items-center gap-2 py-0.5">
      <span className="w-24 shrink-0 text-xs opacity-60">{label}</span>
      <code className="min-w-0 flex-1 truncate text-xs" dir="ltr">
        {value}
      </code>
      {copyable && (
        <button
          type="button"
          className="btn btn-ghost btn-xs btn-square"
          aria-label={t("common.copy")}
          onClick={() => copy(value)}
        >
          <i className="fa-regular fa-copy text-xs" />
        </button>
      )}
    </div>
  );
}

/**
 * A label/value grid for the record's plain facts. Rows whose value is empty
 * are skipped entirely, so callers list every field they have and the grid
 * shows only what this record actually knows.
 *
 * @param {{items: {label: string, value: import("react").ReactNode}[]}} props
 */
export function DetailFacts({ items }) {
  const shown = items.filter(
    (item) =>
      item.value !== null && item.value !== undefined && item.value !== "",
  );
  if (shown.length === 0) return null;
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-box bg-base-200/50 p-3 text-sm">
      {shown.map((item) => (
        <FactPair key={item.label} label={item.label} value={item.value} />
      ))}
    </div>
  );
}

function FactPair({ label, value }) {
  return (
    <>
      <span className="opacity-60">{label}</span>
      <span className="min-w-0 break-words">{value}</span>
    </>
  );
}

/**
 * Long prose — a message body, an error — shown whole, which is the point of
 * the dialog: the table truncated it.
 *
 * @param {{label: string, value: string|null|undefined, tone?: string}} props
 */
export function DetailText({ label, value, tone = "" }) {
  if (!value) return null;
  return (
    <div>
      <p className="mb-1 text-xs opacity-60">{label}</p>
      <p
        className={`max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-box bg-base-200/50 p-3 text-sm ${tone}`}
      >
        {value}
      </p>
    </div>
  );
}

export default {
  DetailsDialog,
  DetailRow,
  DetailFacts,
  DetailText,
  rowClickProps,
  useCopy,
  CLICKABLE_ROW_CLASS,
};
