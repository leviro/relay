/**
 * Who a job was addressed to, in words a person can read.
 *
 * **A row never shows a raw identifier.** `recipient_phone` is only the JID's
 * local part (`services/recipientDirectory.js`), so for a group, a channel or
 * a newsletter it is an 18-digit id — something no operator can recognise,
 * and which told them nothing when it appeared as the recipient of every
 * scheduled send. A name if one is known; the number when the recipient is a
 * person, because that *is* how people read a phone contact; otherwise the
 * kind of chat it is, which at least says what they are looking at.
 *
 * The id is not lost, it is relocated: the details dialog prints it in full,
 * with a copy button, which is where somebody who actually needs it will look.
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
 * Which kind of chat a JID addresses, as a locale key.
 *
 * Mirrors `src/lib/chatKind.js` on the server; kept separate because the
 * client needs a translation key rather than a bare word.
 *
 * @param {string} jid
 * @returns {string} a key under `chatKind.*`
 */
export function chatKindKey(jid) {
  const value = String(jid ?? "");
  if (!value) return "chatKind.unknown";
  if (value === "status@broadcast") return "chatKind.status";
  if (value.endsWith("@g.us")) return "chatKind.group";
  if (value.endsWith("@newsletter")) return "chatKind.channel";
  if (value.endsWith("@s.whatsapp.net") || value.endsWith("@lid")) {
    return "chatKind.person";
  }
  return "chatKind.unknown";
}

/**
 * @param {object|null} job a job DTO (snake_case spellings, as the tables use)
 * @returns {{
 *   name: string,
 *   phone: string,
 *   jid: string,
 *   primary: string,
 *   secondary: string,
 *   fallbackKey: string,
 * }} `primary` is what to show as the recipient, or `""` when nothing
 *   human-readable is known — render `primary || t(fallbackKey)` so a chat id
 *   never reaches the page. `secondary` is the number, present only when it
 *   adds something `primary` does not already say.
 */
export function recipientIdentity(job) {
  const name = (job?.recipient_name ?? job?.recipientName ?? "").trim();
  const raw = (job?.recipient_phone ?? job?.recipientPhone ?? "").trim();
  const phone = looksLikePhone(raw) ? raw : "";
  const jid = job?.jid ?? "";

  // Deliberately no `|| jid`: an unnamed group or channel falls through to the
  // caller's `fallbackKey`, which says "WhatsApp channel" rather than
  // reprinting eighteen digits nobody can place.
  const primary = name || phone;
  const secondary = phone && phone !== primary ? phone : "";

  return {
    name,
    phone,
    jid,
    primary,
    secondary,
    fallbackKey: chatKindKey(jid),
  };
}

/**
 * The one line a table shows for a recipient.
 *
 * A convenience over {@link recipientIdentity} for the many call sites that
 * only want the label — and the reason none of them can accidentally fall back
 * to the JID.
 *
 * @param {object|null} job
 * @param {(key: string) => string} t
 * @returns {string}
 */
export function recipientLabel(job, t) {
  const { primary, fallbackKey } = recipientIdentity(job);
  return primary || t(fallbackKey);
}

export default {
  looksLikePhone,
  recipientIdentity,
  recipientLabel,
  chatKindKey,
};
