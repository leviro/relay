/**
 * Client-side mirror of the interactive-message rules.
 *
 * `src/lib/interactiveMessage.js` on the server stays authoritative — it is
 * what actually builds the proto, and it validates again on every send. This
 * exists for the two things the server cannot do from the other side of a
 * request: tell the compose form whether "Send now" should be enabled, and
 * render the live preview while the operator is still typing.
 *
 * The rules are kept deliberately minimal and are the *same* conditions the
 * server would reject on, not a stricter subset. A form that enables its button
 * for a payload the API refuses is worse than no check at all, and one that
 * disables it for a payload the API accepts is the bug being fixed here.
 */

/** Interactive message types, matching the server's `INTERACTIVE_TYPES`. */
export const INTERACTIVE_TYPES = ["poll", "buttons", "list"];

const trimmed = (value) => String(value ?? "").trim();

/** Types whose call-to-action carries a second value beside its label. */
const CTA_VALUE_FIELD = {
  url: "url",
  call: "phoneNumber",
  copy: "copyCode",
};

function isPollComplete(poll) {
  if (!trimmed(poll?.name)) return false;
  const options = (poll?.options ?? []).map(trimmed).filter(Boolean);
  // Duplicates are rejected server-side: WhatsApp keys a vote by the option
  // text, so two identical options make the tally ambiguous.
  return options.length >= 2 && new Set(options).size === options.length;
}

function isButtonsComplete(payload) {
  if (!trimmed(payload?.body)) return false;
  const buttons = payload?.buttons ?? [];
  if (buttons.length === 0) return false;

  return buttons.every((button) => {
    if (!trimmed(button?.text)) return false;
    const field = CTA_VALUE_FIELD[button?.type ?? "reply"];
    if (!field) return true;
    const value = trimmed(button?.[field]);
    if (!value) return false;
    // A javascript: or data: URL in a button is a phishing vector, and the
    // server refuses it — so the form must not offer to send it either.
    if (field === "url") return /^https?:\/\//i.test(value);
    return true;
  });
}

function isListComplete(payload) {
  if (!trimmed(payload?.body)) return false;
  if (!trimmed(payload?.buttonText)) return false;
  const sections = payload?.sections ?? [];
  if (sections.length === 0) return false;
  return sections.every((section) => {
    const rows = section?.rows ?? [];
    return rows.length > 0 && rows.every((row) => trimmed(row?.title));
  });
}

/**
 * Is this payload complete enough to send?
 *
 * @param {"poll"|"buttons"|"list"} type
 * @param {object} payload
 * @returns {boolean}
 */
export function isInteractiveComplete(type, payload) {
  if (type === "poll") return isPollComplete(payload);
  if (type === "buttons") return isButtonsComplete(payload);
  if (type === "list") return isListComplete(payload);
  return false;
}

/**
 * The plain-text rendering of an interactive message, matching the server's
 * `interactivePreviewText`.
 *
 * This is not decoration: a recipient whose client does not support native
 * flow sees exactly this and nothing else, so showing it in the mockup is
 * showing a real possible outcome rather than an idealised one.
 *
 * @param {"poll"|"buttons"|"list"} type
 * @param {object} payload
 * @returns {string}
 */
export function interactivePreviewText(type, payload) {
  if (type === "poll") {
    const options = (payload?.options ?? []).map(trimmed).filter(Boolean);
    return [trimmed(payload?.name), ...options.map((o) => `• ${o}`)]
      .filter(Boolean)
      .join("\n");
  }

  if (type === "buttons") {
    const labels = (payload?.buttons ?? [])
      .map((button) => trimmed(button?.text))
      .filter(Boolean)
      .map((label) => `[${label}]`)
      .join(" ");
    return [trimmed(payload?.body), labels].filter(Boolean).join("\n");
  }

  if (type === "list") {
    const rows = (payload?.sections ?? [])
      .flatMap((section) => section?.rows ?? [])
      .map((row) => trimmed(row?.title))
      .filter(Boolean)
      .map((title) => `• ${title}`);
    return [trimmed(payload?.body), ...rows].filter(Boolean).join("\n");
  }

  return "";
}
