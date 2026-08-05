import { Link } from "react-router-dom";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * A consistent "this needs a live connection" indicator, with two distinct
 * tiers rather than one generic warning:
 *
 * - **Never connected** (`everConnected: false`): there's genuinely nothing
 *   to do yet (no directory ever synced), so this renders a prominent
 *   empty-state callout with a clear next step.
 * - **Was connected, offline now** (`everConnected: true`): cached data
 *   exists and the app's own retry/queue machinery still works while
 *   disconnected (e.g. a scheduled WhatsApp send just waits for
 *   reconnection), so this renders a quieter dismissible-style banner
 *   instead of blocking anything.
 *
 * Renders nothing when `connected` is true.
 *
 * @param {object} props
 * @param {boolean} props.connected
 * @param {boolean} props.everConnected
 * @param {string} props.title shown only in the "never connected" tier
 * @param {string} props.message shown in the "never connected" tier
 * @param {string} [props.offlineMessage] shown in the "was connected, offline now" tier — defaults to `message` if the same wording fits both
 * @param {string} props.ctaHref
 * @param {string} [props.ctaLabel]
 */
export default function ConnectionGate({
  connected,
  everConnected,
  title,
  message,
  offlineMessage,
  ctaHref,
  ctaLabel,
}) {
  const { t } = useTranslation();
  // Callers pass fully-formed, page-specific copy for `title`/`message`; only
  // the fallback label belongs to this component.
  const label = ctaLabel ?? t("common.connect");

  if (connected) return null;

  if (!everConnected) {
    return (
      <div className="rounded-xl border-2 border-dashed border-warning/40 bg-warning/5 p-6 text-center">
        <i className="fa-solid fa-plug-circle-xmark mb-3 text-3xl text-warning" />
        <p className="font-semibold">{title}</p>
        <p className="mt-1 text-sm text-base-content/60">{message}</p>
        <Link to={ctaHref} className="btn btn-warning btn-sm mt-4 gap-2">
          <i className="fa-solid fa-plug" />
          {label}
        </Link>
      </div>
    );
  }

  return (
    <div role="alert" className="alert alert-warning mb-4 text-sm">
      <i className="fa-solid fa-triangle-exclamation" />
      <span>{offlineMessage ?? message}</span>
      <Link to={ctaHref} className="btn btn-ghost btn-xs gap-1">
        {label}
      </Link>
    </div>
  );
}
