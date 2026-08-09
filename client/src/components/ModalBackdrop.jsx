import { useTranslation } from "../lib/i18n.jsx";

/**
 * The click-outside half of a modal. (Escape is the `<dialog>` element's own
 * behaviour and needs nothing from us.)
 *
 * `modalRef` is optional: when it is absent the backdrop closes whichever
 * `<dialog>` it is rendered inside. That fallback is not a nicety — a caller
 * that forgot the prop used to throw `Cannot read properties of undefined`
 * on every outside click, which is a broken modal reported as "clicking
 * outside does nothing".
 *
 * @param {object} props
 * @param {import("react").RefObject} [props.modalRef]
 * @param {() => void} [props.onClose]
 * @param {string} [props.label]
 */
export default function ModalBackdrop({ modalRef, onClose, label }) {
  const { t } = useTranslation();

  function close(event) {
    const dialog = modalRef?.current ?? event.currentTarget.closest("dialog");
    dialog?.close();
    onClose?.();
  }

  return (
    <button
      type="button"
      className="modal-backdrop border-0 p-0"
      aria-label={label ?? t("dialog.close")}
      onClick={close}
    />
  );
}
