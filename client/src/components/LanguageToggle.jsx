import { useTranslation } from "../lib/i18n.jsx";

/**
 * Language switcher.
 *
 * Each option is labelled in its **own** language ("العربية", not "Arabic"),
 * because someone who has landed in a language they can't read needs to
 * recognise the one they want — that's the whole job of this control.
 *
 * @param {object} props
 * @param {boolean} [props.compact] icon-only trigger, for the top bar
 * @param {string} [props.className]
 */
export default function LanguageToggle({ compact = false, className = "" }) {
  const { t, locale, setLocale, locales } = useTranslation();
  const active = locales[locale];

  return (
    <div className={`dropdown dropdown-end ${className}`}>
      <button
        type="button"
        tabIndex={0}
        className={
          compact
            ? "btn btn-ghost btn-circle"
            : "btn btn-ghost btn-sm gap-2 normal-case"
        }
        aria-label={t("language.switch")}
        title={t("language.switch")}
      >
        <i className="fa-solid fa-language text-lg" />
        {!compact && <span>{active?.nativeLabel}</span>}
      </button>
      <ul
        // biome-ignore lint/a11y/noNoninteractiveTabindex: required for DaisyUI dropdown focus behaviour
        tabIndex={0}
        className="dropdown-content menu z-50 mt-2 w-44 rounded-box border border-base-300 bg-base-100 p-2 shadow-lg"
      >
        {Object.values(locales).map((entry) => (
          <li key={entry.code}>
            <button
              type="button"
              lang={entry.code}
              dir={entry.dir}
              className={`justify-between gap-2 ${entry.code === locale ? "menu-active" : ""}`}
              onClick={() => setLocale(entry.code)}
            >
              <span>{entry.nativeLabel}</span>
              {entry.code === locale && (
                <i className="fa-solid fa-check text-xs" />
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
