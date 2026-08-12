import { formatCount } from "../../lib/date.js";
import { useTranslation } from "../../lib/i18n.jsx";
import ActionMenu from "../ActionMenu.jsx";
import ScrollTabs from "../ScrollTabs.jsx";

/**
 * The tab strip, the search box, and the four things an operator can do to the
 * whole list at once.
 *
 * The validation progress bar lives here rather than beside the table because
 * it describes the *action* that started it — and it is the only feedback a run
 * gives once the toast has gone.
 *
 * @param {object} props
 * @param {string} props.tab
 * @param {(tab: string) => void} props.onTabChange
 * @param {string} props.search
 * @param {(value: string) => void} props.onSearchChange
 * @param {(event: Event) => void} props.onImportFile
 * @param {() => void} props.onShowFormat
 * @param {() => void} props.onValidateAll
 * @param {() => void} props.onAddContact
 * @param {boolean} props.validating
 * @param {{active: boolean, current: number, total: number}} props.progress
 */
export default function ContactsToolbar({
  tab,
  onTabChange,
  search,
  onSearchChange,
  onImportFile,
  onShowFormat,
  onValidateAll,
  onAddContact,
  validating,
  progress,
}) {
  const { t } = useTranslation();
  const busy = validating || progress.active;

  return (
    <>
      <div className="flex flex-col gap-4 w-full items-center">
        {/* Two things, so a segmented control rather than a scrolling strip
            — see ScrollTabs. A strip cut short at two reads as the start of a
            longer list, and an operator looks for the rest of it. */}
        <ScrollTabs
          variant="segmented"
          ariaLabel={t("nav.contacts")}
          value={tab}
          onChange={onTabChange}
          items={[
            {
              value: "contacts",
              label: t("nav.contacts"),
              icon: "fa-address-book",
            },
            {
              value: "channels",
              label: t("campaign.channels"),
              icon: "fa-bullhorn",
            },
          ]}
        />
        {/* Searching applies to both halves. It used to be inside the
            `contacts` branch, so opening Channels removed the search box
            entirely and left a grid with no way to narrow it. The icon is
            inside the field rather than absolutely positioned over it —
            daisyUI's `.input` is itself a flex container in v5, so an overlaid
            icon sat under the control instead of in it. */}
        <div className="flex w-full flex-col gap-2">
          <label className="input w-full">
            <i
              className="fa-solid fa-magnifying-glass text-base-content/50"
              aria-hidden="true"
            />
            <input
              autoComplete="off"
              type="search"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder={
                tab === "channels"
                  ? t("contacts.searchChannels")
                  : t("contacts.searchPlaceholder")
              }
              aria-label={
                tab === "channels"
                  ? t("contacts.searchChannels")
                  : t("contacts.searchPlaceholder")
              }
              className="grow"
            />
          </label>
          {tab === "contacts" && (
            <div className="flex flex-wrap items-stretch gap-2">
              <ActionMenu
                label={t("contacts.import")}
                icon="fa-file-import"
                align="top"
                showLabel
                containerClassName="flex-1 basis-0 min-w-[9rem]"
                buttonClassName="btn btn-outline gap-2 w-full"
                menuClassName="w-60"
              >
                <li>
                  <label className="gap-2 cursor-pointer">
                    <i className="fa-solid fa-file-csv text-success" />
                    {t("contacts.uploadFile")}
                    <input
                      type="file"
                      accept=".csv,.xlsx"
                      className="hidden"
                      onChange={onImportFile}
                    />
                  </label>
                </li>
                <li>
                  <a
                    href="/templates/contacts-template.csv"
                    download
                    className="gap-2"
                  >
                    <i className="fa-solid fa-download text-info" />
                    {t("contacts.downloadTemplate")}
                  </a>
                </li>
                <li>
                  <button
                    type="button"
                    className="gap-2"
                    onClick={onShowFormat}
                  >
                    <i className="fa-solid fa-table-list text-warning" />
                    {t("contacts.fileFormat")}
                  </button>
                </li>
              </ActionMenu>
              <button
                type="button"
                className="btn btn-outline btn-info gap-2 flex-1 basis-0 min-w-[9rem]"
                onClick={onValidateAll}
                disabled={busy}
              >
                <i
                  className={`fa-solid fa-check-double ${busy ? "animate-spin" : ""}`}
                />
                <span>
                  {busy ? t("contacts.validating") : t("contacts.validateAll")}
                </span>
              </button>
              <button
                type="button"
                className="btn btn-primary gap-2 flex-1 basis-0 min-w-[9rem]"
                onClick={onAddContact}
              >
                <i className="fa-solid fa-plus" />
                <span>{t("contacts.add")}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {progress.active && (
        <div className="w-full mb-4">
          <div className="flex items-center gap-3 p-3 bg-info/10 rounded-lg">
            <span className="loading loading-spinner loading-sm text-info" />
            <div className="flex-1">
              <div className="flex justify-between text-sm mb-1">
                <span className="font-medium">{t("contacts.validating")}</span>
                {/* LTR-pinned: a `used / max` pair reorders under bidi and
                    becomes unreadable. */}
                <span dir="ltr">
                  {formatCount(progress.current)}/{formatCount(progress.total)}
                </span>
              </div>
              <progress
                className="progress progress-info w-full"
                value={progress.current}
                max={progress.total}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
