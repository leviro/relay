import { useTranslation } from "../../lib/i18n.jsx";

/**
 * What WhatsApp said about a number, as one badge.
 *
 * Four states, and "not validated" is a real one rather than an absence: a row
 * that has never been checked looks identical to one WhatsApp rejected if the
 * badge is only rendered for the answers, and the operator has no way to tell
 * "we have not asked" from "the answer was no".
 *
 * @param {{validated: number|undefined}} props
 */
export default function ValidationBadge({ validated }) {
  const { t } = useTranslation();

  if (validated === 1) {
    return (
      <span className="badge badge-success gap-1">
        <i className="fa-brands fa-whatsapp text-xs" />
        {t("contacts.onWhatsApp")}
      </span>
    );
  }
  if (validated === 2) {
    return (
      <span className="badge badge-warning gap-1">
        <i className="fa-solid fa-user-slash text-xs" />
        {t("contacts.notOnWhatsApp")}
      </span>
    );
  }
  if (validated === 3) {
    return (
      <span className="badge badge-error gap-1">
        <i className="fa-solid fa-triangle-exclamation text-xs" />
        {t("contacts.invalidNumber")}
      </span>
    );
  }
  return (
    <span className="badge badge-ghost gap-1">
      <i className="fa-solid fa-circle-question text-xs" />
      {t("contacts.notValidated")}
    </span>
  );
}
