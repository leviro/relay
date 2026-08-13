/**
 * A control whose explanation is available without being printed under it.
 *
 * The Connections page is what this is for. "Reconnect" and "Refresh data" sat
 * above two paragraphs each — four lines of prose about two buttons, which
 * pushed the QR card off a phone screen entirely — and the paragraphs could
 * not simply be deleted, because the two names are close enough that the
 * difference between them is the part worth keeping.
 *
 * So the text moves rather than goes. daisyUI's tooltip is a CSS
 * pseudo-element and is not in the accessibility tree at all, so using it
 * alone would shorten the page for sighted mouse users and delete the
 * explanation for everyone else. The same string is therefore also rendered
 * `sr-only`, and the caller points its control at it with
 * `aria-describedby={`${id}-hint`}` — a description rather than a name, so it
 * supplements "Reconnect" instead of replacing it.
 *
 * The wrapper is `block w-full` because daisyUI's `tooltip` is
 * `display: inline-block`, which would otherwise stop a `w-full` button inside
 * it from filling its grid cell.
 *
 * @param {object} props
 * @param {string} props.id used to build the description's element id; the
 *   caller passes `${id}-hint` to its control's `aria-describedby`
 * @param {string} props.hint
 * @param {import("react").ReactNode} props.children the control itself
 */
export default function ExplainedAction({ id, hint, children }) {
  return (
    <div className="tooltip block w-full" data-tip={hint}>
      {children}
      <span id={`${id}-hint`} className="sr-only">
        {hint}
      </span>
    </div>
  );
}
