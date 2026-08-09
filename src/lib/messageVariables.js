/**
 * `{{variable}}` in an ordinary message.
 *
 * Templates have always supported placeholders, but only the spreadsheet-driven
 * bulk send ever filled them in: loading a template into Compose and sending it
 * delivered the literal text `Hello, {{name}}`. The recipient is known at queue
 * time, so the app can answer `{{name}}` itself.
 *
 * Two deliberate differences from `templatesService.applyVariables`, which
 * serves the spreadsheet path:
 *
 * - **Unknown placeholders are left alone.** On the spreadsheet path the
 *   columns define the complete variable set, so anything unmatched is a typo
 *   worth erasing. Here there is no such contract, and silently deleting text
 *   the operator wrote is worse than showing them that `{{discount}}` is not
 *   something this app knows — they can see it in the queue row before it
 *   goes, and in the preview before that.
 * - **Matching is case-insensitive and tolerates spaces**, because `{{ Name }}`
 *   is what people type.
 */

/** What a recipient can supply, in the order the docs list them. */
export const MESSAGE_VARIABLES = ["name", "first_name", "phone", "jid"];

const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
// A separate, non-global copy: `RegExp.test` on a `/g` regex advances
// `lastIndex`, so reusing the one above would return alternating answers for
// the same input.
const HAS_PLACEHOLDER = /\{\{\s*[a-zA-Z0-9_]+\s*\}\}/;

/**
 * The values for one recipient.
 *
 * @param {{name?: string|null, phone?: string|null, jid?: string|null}} recipient
 * @returns {Record<string, string>}
 */
export function recipientVariables({ name, phone, jid } = {}) {
  const fullName = String(name ?? "").trim();
  return {
    name: fullName,
    // The greeting people actually want: "Hello, Ahmed" rather than
    // "Hello, Ahmed Mohamed Ali".
    first_name: fullName ? fullName.split(/\s+/)[0] : "",
    phone: String(phone ?? "").trim(),
    jid: String(jid ?? "").trim(),
  };
}

/**
 * Replace the placeholders this app can answer.
 *
 * A variable that resolves to an empty string — an unnamed contact's
 * `{{name}}` — is replaced with nothing rather than left as the raw
 * placeholder: the recipient would otherwise receive braces, which is the one
 * outcome nobody wants.
 *
 * @param {string|null|undefined} text
 * @param {Record<string, string>} values
 * @returns {string} the rendered text (`""` for no input)
 */
export function applyMessageVariables(text, values = {}) {
  if (!text) return text ?? "";
  const lookup = new Map(
    Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return String(text).replace(PLACEHOLDER, (whole, name) => {
    const key = name.toLowerCase();
    return lookup.has(key) ? String(lookup.get(key) ?? "") : whole;
  });
}

/**
 * Convenience for the send paths: render both bodies for one recipient.
 *
 * @param {{text?: string|null, caption?: string|null}} message
 * @param {{name?: string|null, phone?: string|null, jid?: string|null}} recipient
 * @returns {{text: string|null, caption: string|null}}
 */
export function renderForRecipient(message, recipient) {
  const values = recipientVariables(recipient);
  return {
    text: message?.text
      ? applyMessageVariables(message.text, values)
      : (message?.text ?? null),
    caption: message?.caption
      ? applyMessageVariables(message.caption, values)
      : (message?.caption ?? null),
  };
}

/**
 * Whether a body contains anything this app would substitute — used to decide
 * whether resolving the recipient's name is worth a lookup at all.
 *
 * @param {...(string|null|undefined)} bodies
 * @returns {boolean}
 */
export function hasMessageVariables(...bodies) {
  return bodies.some((body) => body && HAS_PLACEHOLDER.test(String(body)));
}

export default {
  MESSAGE_VARIABLES,
  applyMessageVariables,
  recipientVariables,
  renderForRecipient,
  hasMessageVariables,
};
