import { contactId } from "../../lib/contactIdentity.js";
import { useTranslation } from "../../lib/i18n.jsx";
import ModalBackdrop from "../ModalBackdrop.jsx";

/**
 * Name a new group.
 *
 * @param {object} props
 * @param {import("react").RefObject<HTMLDialogElement>} props.modalRef
 * @param {string} props.value
 * @param {(value: string) => void} props.onChange
 * @param {() => void} props.onCreate
 */
export function CreateGroupDialog({ modalRef, value, onChange, onCreate }) {
  const { t } = useTranslation();

  return (
    <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
      <div className="modal-box">
        <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
          <i className="fa-solid fa-folder-plus text-primary" />
          {t("contacts.createGroup")}
        </h3>
        <div className="form-control w-full">
          <label htmlFor="group-name" className="label">
            <span className=" flex items-center gap-2">
              <i className="fa-solid fa-tag text-base-content/50" />
              {t("contacts.groupName")}
            </span>
          </label>
          <input
            autoComplete="off"
            id="group-name"
            type="text"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="input  w-full"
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
            type="button"
            className="btn btn-primary gap-2"
            onClick={onCreate}
          >
            <i className="fa-solid fa-check" />
            {t("common.create")}
          </button>
        </div>
      </div>
      <ModalBackdrop modalRef={modalRef} label={t("contacts.closeGroupForm")} />
    </dialog>
  );
}

/**
 * Two panes: contacts not in the group, and contacts in it.
 *
 * Every click is a request, and both sides move optimistically — see
 * `useContactGroups` for why, and for what happens when one fails.
 *
 * @param {object} props
 * @param {import("react").RefObject<HTMLDialogElement>} props.modalRef
 * @param {object[]} props.available
 * @param {object[]} props.members
 * @param {string} props.search
 * @param {(value: string) => void} props.onSearchChange
 * @param {(id: string) => void} props.onAdd
 * @param {(id: string) => void} props.onRemove
 */
export function GroupMembersDialog({
  modalRef,
  available,
  members,
  search,
  onSearchChange,
  onAdd,
  onRemove,
}) {
  const { t } = useTranslation();

  return (
    <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
      <div className="modal-box w-11/12 max-w-3xl">
        <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
          <i className="fa-solid fa-users-gear text-primary" />
          {t("contacts.manageGroupMembers")}
        </h3>
        <div className="flex gap-4 h-96">
          <div className="flex-1 flex flex-col border rounded-lg p-2">
            <h4 className="font-bold text-sm mb-2 text-center text-base-content/70 flex items-center justify-center gap-2">
              <i className="fa-solid fa-users" />
              {t("contacts.availableContacts")}
            </h4>
            <input
              autoComplete="off"
              type="text"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder={t("select.searchPlaceholder")}
              className="input input-sm  mb-2 w-full"
            />
            <div className="overflow-y-auto flex-1 space-y-1">
              {available.map((contact) => (
                <div
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      event.currentTarget.click();
                    }
                  }}
                  key={contactId(contact)}
                  className="flex justify-between items-center p-2 hover:bg-base-200 rounded cursor-pointer group"
                  onClick={() => onAdd(contactId(contact))}
                >
                  <span className="text-sm">{contact.name}</span>
                  <span className="btn btn-xs btn-ghost btn-circle text-success opacity-0 group-hover:opacity-100">
                    <i className="fa-solid fa-plus" />
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex-1 flex flex-col border rounded-lg p-2 bg-base-200/50">
            <h4 className="font-bold text-sm mb-2 text-center text-base-content/70 flex items-center justify-center gap-2">
              <i className="fa-solid fa-user-group" />
              {t("contacts.currentMembers")}
            </h4>
            <div className="overflow-y-auto flex-1 space-y-1">
              {members.map((member) => (
                <div
                  key={contactId(member)}
                  className="flex justify-between items-center p-2 bg-base-100 rounded shadow-sm"
                >
                  <span className="text-sm">{member.name}</span>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost btn-circle text-error"
                    aria-label={t("contacts.removeMember", {
                      name: member.name,
                    })}
                    onClick={() => onRemove(contactId(member))}
                  >
                    <i className="fa-solid fa-xmark" />
                  </button>
                </div>
              ))}
              {members.length === 0 && (
                <div className="text-center text-xs opacity-50 mt-10">
                  <i className="fa-solid fa-users-slash text-2xl mb-2 opacity-30 block" />
                  {t("contacts.noMembers")}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="modal-action">
          <button
            type="button"
            className="btn"
            onClick={() => modalRef.current?.close()}
          >
            {t("common.done")}
          </button>
        </div>
      </div>
      <ModalBackdrop modalRef={modalRef} label={t("contacts.closeMembers")} />
    </dialog>
  );
}
