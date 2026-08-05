import { Children } from "react";
import { useTranslation } from "../lib/i18n.jsx";

function header(column, index) {
  if (typeof column === "string") {
    return { key: `${column}-${index}`, label: column, className: "" };
  }
  return {
    key: column.key || `${column.label}-${index}`,
    label: column.label,
    className: column.className || "",
  };
}

export function EmptyTableRow({ colSpan, icon, text }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-12 text-center">
        <div className="flex flex-col items-center justify-center gap-3 text-base-content/75">
          <i
            className={`fa-solid ${icon} text-4xl opacity-35`}
            aria-hidden="true"
          />
          <p className="font-medium">{text}</p>
        </div>
      </td>
    </tr>
  );
}

export default function DataTable({
  columns,
  children,
  empty,
  emptyIcon = "fa-inbox",
  emptyText,
  containerClassName = "overflow-x-auto",
  tableClassName = "table",
}) {
  const { t } = useTranslation();
  const normalizedColumns = columns.map(header);
  const isEmpty = empty ?? Children.count(children) === 0;

  return (
    <div className={containerClassName}>
      <table className={tableClassName}>
        <thead>
          <tr>
            {normalizedColumns.map((column) => (
              <th
                key={column.key}
                className={`text-base-content/75 ${column.className}`}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {isEmpty ? (
            <EmptyTableRow
              colSpan={normalizedColumns.length}
              icon={emptyIcon}
              text={emptyText ?? t("common.nothingToShow")}
            />
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}
