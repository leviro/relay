import { formatCount } from "../../lib/date.js";
import { useTranslation } from "../../lib/i18n.jsx";
import ActionMenu from "../ActionMenu.jsx";

/**
 * The group list, which is also the list filter.
 *
 * @param {object} props
 * @param {object[]} props.groups
 * @param {number} props.contactCount
 * @param {string|null} props.selectedGroup
 * @param {(id: string|null) => void} props.onSelect
 * @param {(id: string) => void} props.onManageMembers
 * @param {(id: string) => void} props.onDelete
 * @param {() => void} props.onCreate
 */
export default function GroupSidebar({
  groups,
  contactCount,
  selectedGroup,
  onSelect,
  onManageMembers,
  onDelete,
  onCreate,
}) {
  const { t } = useTranslation();

  return (
    <div className="w-full xl:w-1/4 space-y-4">
      <div className="card bg-base-100 shadow-xl animate-fade-in-up">
        <div className="card-body p-4">
          <div className="flex justify-between items-center mb-4">
            <h2 className="card-title text-lg gap-2">
              <i className="fa-solid fa-folder text-primary" />
              {t("campaign.groups")}
            </h2>
            <button
              type="button"
              className="btn btn-sm btn-circle btn-ghost"
              aria-label={t("contacts.createGroup")}
              onClick={onCreate}
            >
              <i className="fa-solid fa-plus" />
            </button>
          </div>

          {/* `flex-nowrap` is load-bearing: daisyUI's `.menu` is
              `flex-flow: column wrap`, and a wrapping column's single flex line
              takes the width of its widest item — so one long group name pushed
              the whole list past the page and no `min-w-0`/`truncate` below
              could resolve against it. The sidebar's nav menu carries the same
              class for the same reason. */}
          <ul className="menu w-full min-w-0 flex-nowrap gap-2 rounded-box bg-base-200">
            <li className="min-w-0">
              <button
                type="button"
                onClick={() => onSelect(null)}
                className={`gap-2 ${selectedGroup === null ? "menu-active" : ""}`}
              >
                <i className="fa-solid fa-users" />
                <span className="flex-1">{t("contacts.all")}</span>
                <span className="badge badge-sm">
                  {formatCount(contactCount)}
                </span>
              </button>
            </li>
            {groups.map((group) => (
              <li key={group.id} className="min-w-0 ps-6">
                <div
                  className={`relative flex w-full min-w-0 items-center gap-2 ${selectedGroup === group.id ? "menu-active" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(group.id)}
                    className="flex min-w-0 flex-1 items-center gap-2"
                  >
                    <i className="fa-solid fa-folder-open" />
                    <span className="flex-1 truncate">{group.name}</span>
                    <span className="badge badge-sm">
                      {formatCount(group.member_count)}
                    </span>
                  </button>
                  <ActionMenu
                    label={t("contacts.groupActions", { name: group.name })}
                    align="left"
                    buttonClassName="btn btn-ghost btn-xs btn-circle"
                    menuClassName="w-44"
                  >
                    <li>
                      <button
                        type="button"
                        onClick={() => onManageMembers(group.id)}
                        className="text-info gap-2"
                      >
                        <i className="fa-solid fa-users-gear" />
                        {t("contacts.manageMembers")}
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => onDelete(group.id)}
                        className="text-error gap-2"
                      >
                        <i className="fa-solid fa-trash" />
                        {t("common.delete")}
                      </button>
                    </li>
                  </ActionMenu>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
