import { useTranslation } from "../lib/i18n.jsx";

export default function ModalBackdrop({ modalRef, onClose, label }) {
  const { t } = useTranslation();

  function close() {
    modalRef.current?.close();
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
