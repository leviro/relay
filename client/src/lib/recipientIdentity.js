/**
 * Who a job was addressed to, in words a person can read.
 *
 * A job row carries three things that might name its recipient — a resolved
 * contact name, a "phone", and the JID — and the tables were showing the wrong
 * two. `recipient_phone` is only ever the JID's local part
 * (`services/recipientDirectory.js`), so for a group, a channel or a
 * newsletter it is an 18-digit id, not a number; printing it under the label
 * "Phone", as the details dialog did, is the app stating something false about
 * the recipient. And when no name resolved, the row said "Unknown" while the
 * identifier that would have answered the question sat right underneath it.
 *
 * So: a name when there is one, the number when the recipient is a person, and
 * the chat id when it is not — never a placeholder standing in for something
 * the row already knows.
 */

/**
 * Whether a value can be a phone number rather than a chat id.
 *
 * E.164 allows at most 15 digits, and no real subscriber number is shorter
 * than 7. WhatsApp's group and newsletter ids are 18 and up, so the two do not
 * overlap in practice.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function looksLikePhone(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length !== String(value ?? "").replace(/[+\s-]/g, "").length) {
    // Letters in it — a username or a handle, not a number.
    return false;
  }
  return digits.length >= 7 && digits.length <= 15;
}

/**
 * @param {object|null} job a job DTO (snake_case spellings, as the tables use)
 * @returns {{
 *   name: string,
 *   phone: string,
 *   jid: string,
 *   primary: string,
 *   secondary: string,
 * }} `primary` is what to show as the recipient; `secondary` is the number,
 *   present only when it adds something the primary line does not already say
 */
export function recipientIdentity(job) {
  const name = (job?.recipient_name ?? job?.recipientName ?? "").trim();
  const raw = (job?.recipient_phone ?? job?.recipientPhone ?? "").trim();
  const phone = looksLikePhone(raw) ? raw : "";
  const jid = job?.jid ?? "";

  // A named contact shows both, which is what the request asked for; an
  // unnamed one shows the number alone rather than "Unknown" above it.
  const primary = name || phone || jid;
  const secondary = phone && phone !== primary ? phone : "";

  return { name, phone, jid, primary, secondary };
}

export default { looksLikePhone, recipientIdentity };
