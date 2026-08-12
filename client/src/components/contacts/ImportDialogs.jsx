import { formatCount } from "../../lib/date.js";
import { useTranslation } from "../../lib/i18n.jsx";
import ModalBackdrop from "../ModalBackdrop.jsx";

/**
 * The import schema, kept in step with `extractContactFromRow` in
 * src/services/fileParser.js — that function is what actually decides which
 * header names are recognised, so anything listed here has to exist there.
 */
const CONTACT_IMPORT_COLUMNS = [
  {
    name: "name",
    required: true,
    // The aliases are the literal header strings the parser matches, so they
    // are data, not copy — including the Arabic ones, which the parser has
    // always accepted.
    aliases: ["full name", "fullname", "contact name", "الاسم", "اسم"],
    rulesKey: "contacts.importRuleName",
  },
  {
    name: "phone",
    required: true,
    aliases: ["phone number", "mobile", "tel", "telephone", "رقم الهاتف"],
    rulesKey: "contacts.importRulePhone",
  },
  {
    name: "notes",
    required: false,
    aliases: ["note", "comments", "ملاحظات"],
    rulesKey: "contacts.importRuleNotes",
  },
];

const CONTACT_IMPORT_EXAMPLE = `name,phone,notes
Ahmed Ali,+201012345678,VIP customer
Sara Mohamed,+201098765432,`;

/**
 * What the import actually did.
 *
 * Three counts rather than one, because "imported 40 of 60" leaves the
 * question that matters unanswered: a skipped duplicate and a malformed number
 * need different fixes.
 *
 * @param {object} props
 * @param {import("react").RefObject<HTMLDialogElement>} props.modalRef
 * @param {{inserted: number, skipped: number, invalidFormat: number, errors: object[]}} props.result
 */
export function ImportResultDialog({ modalRef, result }) {
  const { t } = useTranslation();

  return (
    <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
      <div className="modal-box">
        <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
          <i className="fa-solid fa-file-import text-success" />
          {t("contacts.importResults")}
        </h3>
        <div className="space-y-3">
          <div className="stats stats-vertical w-full shadow">
            <div className="stat">
              <div className="stat-title">{t("contacts.inserted")}</div>
              <div className="stat-value text-success">
                {formatCount(result.inserted)}
              </div>
            </div>
            <div className="stat">
              <div className="stat-title">{t("contacts.skipped")}</div>
              <div className="stat-value text-warning">
                {formatCount(result.skipped)}
              </div>
            </div>
            <div className="stat">
              <div className="stat-title">{t("contacts.invalidFormat")}</div>
              <div className="stat-value text-error">
                {formatCount(result.invalidFormat)}
              </div>
            </div>
          </div>
          {result.errors?.length > 0 && (
            <div className="alert alert-warning">
              <div>
                <h4 className="font-bold">{t("contacts.errors")}</h4>
                <ul className="text-xs mt-1 list-disc list-inside">
                  {result.errors.slice(0, 5).map((err) => (
                    <li
                      key={`${err.row || err.name || "error"}-${err.reason || err.error || "unknown"}`}
                    >
                      {err.name
                        ? `${err.name}: ${err.error}`
                        : t("contacts.rowError", {
                            row: err.row,
                            reason: err.reason,
                          })}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
        <div className="modal-action">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => modalRef.current?.close()}
          >
            {t("common.done")}
          </button>
        </div>
      </div>
      <ModalBackdrop modalRef={modalRef} label={t("contacts.closeResults")} />
    </dialog>
  );
}

/**
 * Which columns the parser recognises, before an import rather than after it.
 *
 * @param {object} props
 * @param {import("react").RefObject<HTMLDialogElement>} props.modalRef
 */
export function ImportSchemaDialog({ modalRef }) {
  const { t } = useTranslation();

  return (
    <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
      <div className="modal-box max-w-2xl">
        <h3 className="mb-1 flex items-center gap-2 text-lg font-bold">
          <i className="fa-solid fa-table-list text-warning" />
          {t("contacts.importFormat")}
        </h3>
        <p className="mb-4 text-sm text-base-content/70">
          {t("contacts.importFormatHint")}
        </p>

        <div className="overflow-x-auto rounded-box border border-base-300">
          <table className="table table-sm">
            <thead>
              <tr>
                <th>{t("contacts.column")}</th>
                <th>{t("common.required")}</th>
                <th>{t("contacts.alsoAccepted")}</th>
                <th>{t("contacts.rules")}</th>
              </tr>
            </thead>
            <tbody>
              {CONTACT_IMPORT_COLUMNS.map((column) => (
                <tr key={column.name}>
                  <td className="font-mono font-semibold">{column.name}</td>
                  <td>
                    {column.required ? (
                      <span className="badge badge-error badge-sm">
                        {t("common.required")}
                      </span>
                    ) : (
                      <span className="badge badge-ghost badge-sm">
                        {t("contacts.optional")}
                      </span>
                    )}
                  </td>
                  <td className="text-xs">
                    {column.aliases.map((alias) => (
                      <code
                        key={alias}
                        className="me-1 inline-block rounded bg-base-200 px-1"
                      >
                        {alias}
                      </code>
                    ))}
                  </td>
                  <td className="text-xs text-base-content/70">
                    {t(column.rulesKey)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4">
          <p className="mb-1 text-sm font-medium">{t("contacts.example")}</p>
          <pre className="overflow-x-auto rounded-box bg-base-200 p-3 font-mono text-xs">
            {CONTACT_IMPORT_EXAMPLE}
          </pre>
        </div>

        <ul className="mt-4 space-y-1.5 text-xs text-base-content/70">
          <li className="flex gap-2">
            <i className="fa-solid fa-circle-info mt-0.5 text-info" />
            {t("contacts.importNoteCountry")}
          </li>
          <li className="flex gap-2">
            <i className="fa-solid fa-circle-info mt-0.5 text-info" />
            {t("contacts.importNoteSkipped")}
          </li>
          <li className="flex gap-2">
            <i className="fa-solid fa-circle-info mt-0.5 text-info" />
            {t("contacts.importNoteDuplicate")}
          </li>
        </ul>

        <div className="modal-action">
          <a
            href="/templates/contacts-template.csv"
            download
            className="btn btn-outline gap-2"
          >
            <i className="fa-solid fa-download" />
            {t("contacts.downloadTemplate")}
          </a>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => modalRef.current?.close()}
          >
            {t("pwa.gotIt")}
          </button>
        </div>
      </div>
      <ModalBackdrop
        modalRef={modalRef}
        label={t("contacts.closeFormatHelp")}
      />
    </dialog>
  );
}
