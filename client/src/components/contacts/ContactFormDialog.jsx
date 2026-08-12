import { useTranslation } from "../../lib/i18n.jsx";
import ModalBackdrop from "../ModalBackdrop.jsx";

/**
 * Add a contact, and edit a contact.
 *
 * One component for both, because they were the same three fields twice — the
 * only differences are the heading, the icon, the submit button's colour and
 * its label. Two copies is how the edit dialog ends up missing a field that
 * was added to the create one, which is invisible until somebody notices their
 * notes disappear when they rename a row.
 *
 * The field ids are derived from `idPrefix` rather than hard-coded, because
 * both dialogs exist in the DOM at once — a `<dialog>` is rendered whether or
 * not it is open — and two `<label for="field-3">` elements make the label
 * point at whichever input the browser finds first.
 *
 * @param {object} props
 * @param {import("react").RefObject<HTMLDialogElement>} props.modalRef
 * @param {string} props.idPrefix
 * @param {string} props.title
 * @param {string} props.icon
 * @param {{name: string, phone_number: string, notes: string}} props.value
 * @param {(next: object) => void} props.onChange
 * @param {(event: Event) => void} props.onSubmit
 * @param {boolean} props.busy
 * @param {string} props.submitLabel
 * @param {string} props.busyLabel
 * @param {string} props.submitClassName
 * @param {string} props.closeLabel accessible name for the backdrop
 */
export default function ContactFormDialog({
  modalRef,
  idPrefix,
  title,
  icon,
  value,
  onChange,
  onSubmit,
  busy,
  submitLabel,
  busyLabel,
  submitClassName = "btn-primary",
  closeLabel,
}) {
  const { t } = useTranslation();

  return (
    <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
      <div className="modal-box">
        <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
          <i className={`fa-solid ${icon}`} />
          {title}
        </h3>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="form-control">
            <label htmlFor={`${idPrefix}-name`} className="label">
              <span className=" flex items-center gap-2">
                <i className="fa-solid fa-user text-base-content/50" />
                {t("common.name")}
              </span>
            </label>
            <input
              autoComplete="off"
              id={`${idPrefix}-name`}
              type="text"
              value={value.name}
              onChange={(event) =>
                onChange({ ...value, name: event.target.value })
              }
              className="input  w-full"
              required
            />
          </div>
          <div className="form-control">
            <label htmlFor={`${idPrefix}-phone`} className="label">
              <span className=" flex items-center gap-2">
                <i className="fa-solid fa-phone text-base-content/50" />
                {t("contacts.phoneWithCode")}
              </span>
            </label>
            <input
              autoComplete="off"
              id={`${idPrefix}-phone`}
              type="text"
              value={value.phone_number}
              onChange={(event) =>
                onChange({ ...value, phone_number: event.target.value })
              }
              className="input  w-full"
              placeholder={t("contacts.phonePlaceholder")}
              required
            />
          </div>
          <div className="form-control">
            <label htmlFor={`${idPrefix}-notes`} className="label">
              <span className=" flex items-center gap-2">
                <i className="fa-solid fa-sticky-note text-base-content/50" />
                {t("contacts.notes")}
              </span>
            </label>
            <textarea
              id={`${idPrefix}-notes`}
              value={value.notes}
              onChange={(event) =>
                onChange({ ...value, notes: event.target.value })
              }
              className="textarea  h-24"
            />
          </div>
          <div className="modal-action">
            <button
              type="button"
              className="btn"
              onClick={() => modalRef.current?.close()}
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              className={`btn gap-2 ${submitClassName}`}
              disabled={busy}
            >
              <i
                className={`fa-solid ${busy ? "fa-spinner animate-spin" : "fa-check"}`}
              />
              <span>{busy ? busyLabel : submitLabel}</span>
            </button>
          </div>
        </form>
      </div>
      <ModalBackdrop modalRef={modalRef} label={closeLabel} />
    </dialog>
  );
}
