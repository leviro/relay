import { contactId, contactPhone } from "../../lib/contactIdentity.js";
import { useTranslation } from "../../lib/i18n.jsx";
import DataTable from "../DataTable.jsx";
import { CLICKABLE_ROW_CLASS, rowClickProps } from "../DetailsModal.jsx";
import ValidationBadge from "./ValidationBadge.jsx";

/**
 * The contact list.
 *
 * Rows stay human — a name, a number, a status — and open a details dialog for
 * everything else; `rowClickProps` is the guard that keeps the three buttons in
 * the last column working, since a click on one of them must not also open the
 * dialog behind it.
 *
 * @param {object} props
 * @param {object[]} props.contacts already filtered
 * @param {boolean} props.searching whether a search term is narrowing the list
 * @param {string|null} props.validatingId
 * @param {(contact: object) => void} props.onOpenDetails
 * @param {(id: string) => void} props.onValidate
 * @param {(contact: object) => void} props.onEdit
 * @param {(id: string) => void} props.onDelete
 */
export default function ContactsTable({
  contacts,
  searching,
  validatingId,
  onOpenDetails,
  onValidate,
  onEdit,
  onDelete,
}) {
  const { t } = useTranslation();

  return (
    <DataTable
      columns={[
        t("common.name"),
        t("contacts.phone"),
        { label: t("common.status"), className: "hidden sm:table-cell" },
        { label: t("contacts.notes"), className: "hidden md:table-cell" },
        { label: t("common.actions"), className: "text-end" },
      ]}
      empty={contacts.length === 0}
      emptyIcon="fa-user-plus"
      emptyText={searching ? t("contacts.noMatches") : t("contacts.empty")}
      containerClassName="overflow-x-auto w-full"
      tableClassName="table table-zebra w-full"
    >
      {contacts.map((contact) => (
        <tr
          key={contactId(contact)}
          className={`hover ${CLICKABLE_ROW_CLASS}`}
          {...rowClickProps(() => onOpenDetails(contact))}
        >
          <td className="font-bold flex items-center gap-2 max-w-[180px] truncate">
            <div className="avatar placeholder">
              <div className="bg-primary text-primary-content rounded-full w-8 flex items-center justify-center">
                <span className="text-xs">
                  {contact.name.charAt(0).toUpperCase()}
                </span>
              </div>
            </div>
            {contact.name}
          </td>
          <td className="font-mono text-sm">{contactPhone(contact)}</td>
          <td className="hidden sm:table-cell max-w-[180px] truncate">
            <ValidationBadge validated={contact.validated} />
          </td>
          <td className="text-sm hidden md:table-cell max-w-[250px] truncate">
            {contact.notes || "-"}
          </td>
          <td className="text-end">
            <div className="flex gap-1 justify-end">
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-square text-info"
                onClick={() => onValidate(contactId(contact))}
                disabled={validatingId === contactId(contact)}
                title={t("contacts.validateOne")}
                aria-label={t("contacts.validateOne")}
              >
                <i
                  className={`fa-solid fa-circle-check ${validatingId === contactId(contact) ? "animate-spin" : ""}`}
                />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-square text-warning"
                onClick={() => onEdit(contact)}
                title={t("contacts.editContact")}
                aria-label={t("contacts.editContact")}
              >
                <i className="fa-solid fa-pen" />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-square text-error"
                onClick={() => onDelete(contactId(contact))}
                title={t("contacts.deleteContact")}
                aria-label={t("contacts.deleteContact")}
              >
                <i className="fa-solid fa-trash" />
              </button>
            </div>
          </td>
        </tr>
      ))}
    </DataTable>
  );
}
