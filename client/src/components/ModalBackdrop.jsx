export default function ModalBackdrop({
  modalRef,
  onClose,
  label = "Close dialog",
}) {
  function close() {
    modalRef.current?.close();
    onClose?.();
  }

  return (
    <button
      type="button"
      className="modal-backdrop border-0 p-0"
      aria-label={label}
      onClick={close}
    />
  );
}
