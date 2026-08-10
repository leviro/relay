/**
 * Resolving a WhatsApp contact's two identities.
 *
 * WhatsApp now addresses accounts by **LID** (`<id>@lid`), a per-account
 * identifier that is deliberately not the phone number. The phone-number JID
 * (`<msisdn>@s.whatsapp.net`, "PN") still exists, and either one can be the
 * primary in a payload:
 *
 * - `contacts.upsert` gives `id` in whichever form WhatsApp prefers, plus
 *   optional `lid` and `phoneNumber` fields.
 * - A message key gives `remoteJid` in one form and `remoteJidAlt` in the
 *   other, flagged by `addressingMode`.
 *
 * Storing whichever arrived first splits one person into two rows and makes
 * lookups miss: the cached contact list is keyed by PN, while an inbound
 * message reports a LID. So every writer runs through here and stores both,
 * with the PN as the document key when it is known — that is what the pickers
 * and the send path resolve against.
 *
 * Dependency-free on purpose, so it is testable without booting Baileys.
 */

const PN_SUFFIX = "@s.whatsapp.net";
const LID_SUFFIX = "@lid";

/**
 * @param {unknown} value
 * @returns {string|null} a trimmed JID, or null
 */
function jid(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return text.includes("@") ? text : null;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isPhoneJid(value) {
  return typeof value === "string" && value.endsWith(PN_SUFFIX);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isLidJid(value) {
  return typeof value === "string" && value.endsWith(LID_SUFFIX);
}

/**
 * Whether an identifier addresses an individual account, in either form.
 * Groups (`@g.us`), channels (`@newsletter`), status broadcasts and the
 * `0@s.whatsapp.net` server pseudo-contact are all excluded.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isIndividualJid(value) {
  if (!isPhoneJid(value) && !isLidJid(value)) return false;
  const user = String(value).split("@")[0];
  return Boolean(user) && user !== "0" && !user.startsWith("0");
}

/**
 * Both identities for one contact, from any of the shapes WhatsApp uses.
 *
 * @param {object} source `{id|jid, lid, phoneNumber, remoteJid, remoteJidAlt}`
 * @returns {{jid: string|null, phoneJid: string|null, lid: string|null,
 *   phoneNumber: string|null}} `jid` is the document key: the PN when known,
 *   otherwise the LID, so a contact seen only by LID is still stored once and
 *   is upgraded in place when its number turns up.
 */
export function resolveContactIdentity(source = {}) {
  const candidates = [
    jid(source.id),
    jid(source.jid),
    jid(source.remoteJid),
    jid(source.remoteJidAlt),
    jid(source.lid),
  ].filter(Boolean);

  const phoneJid = candidates.find(isPhoneJid) ?? phoneJidFrom(source);
  const lid = candidates.find(isLidJid) ?? null;
  const key = phoneJid ?? lid;

  return {
    jid: key,
    phoneJid,
    lid,
    phoneNumber: phoneJid ? phoneJid.split("@")[0] : null,
  };
}

/**
 * Where to write a contact, given what the payload managed to say about it.
 *
 * `{jid: identity.jid}` is not good enough as a filter, because plenty of
 * payloads name only the LID: a `picture` notification is
 * `{id: <lid>, imgUrl}`, and the `contacts.update` Baileys emits beside every
 * inbound message is `{id: jidNormalizedUser(participant ?? remoteJid), notify}`.
 * Keyed on the LID alone, each of those upserts a second nameless, numberless
 * row beside the one the history sync already established under the phone
 * number — the exact split this module exists to prevent, arriving through the
 * back door.
 *
 * So a LID-only payload matches on the stored `lid` as well (indexed, sparse),
 * and does **not** rewrite the key of whatever it finds — re-keying a
 * phone-number row to a LID would undo the sync. The mirror case does rewrite:
 * when the number turns up for a row we only ever knew by LID, that row is
 * re-keyed in place, which is the "upgraded in place" this file's header
 * promises. If both rows somehow exist the re-key raises a duplicate key and
 * the phone-number row wins, which is the right survivor.
 *
 * @param {{jid?: string|null, phoneJid?: string|null, lid?: string|null}} identity
 * @returns {{filter: object, rekeyTo: string|null}|null} null when the
 *   identity names nothing to write
 */
export function contactWriteTarget(identity) {
  const key = jid(identity?.jid);
  const phoneJid = jid(identity?.phoneJid) ?? (isPhoneJid(key) ? key : null);
  const lid = jid(identity?.lid) ?? (isLidJid(key) ? key : null);

  if (phoneJid && lid) {
    return {
      filter: { $or: [{ jid: phoneJid }, { jid: lid }] },
      rekeyTo: phoneJid,
    };
  }
  if (phoneJid) return { filter: { jid: phoneJid }, rekeyTo: null };
  if (lid) return { filter: { $or: [{ jid: lid }, { lid }] }, rekeyTo: null };
  return null;
}

/**
 * What an inbound message tells us about the sender's contact record.
 *
 * `pushName` is the only name a message envelope carries — the address-book
 * name lives on the phone and never travels — so for anyone the operator has
 * not saved, this is the difference between a row reading "Leviro" and one
 * reading `7688209621058@lid`. It is written to `notify`, the field a contact
 * sync fills with the same value, and never to `name`.
 *
 * @param {object} message a Baileys message
 * @returns {{jid: string, set: Record<string, string|boolean>}|null} null when
 *   the message says nothing worth storing
 */
export function pushNameUpdate(message) {
  const pushName = message?.pushName;
  const key = message?.key;
  if (!pushName || !key || key.fromMe) return null;

  // A group message's `pushName` belongs to `key.participant`, not to the
  // group, and storing it against the group jid would name the group after
  // whoever spoke last. Channels and status broadcasts have no contact at all.
  if (!isIndividualJid(key.remoteJid) && !isIndividualJid(key.remoteJidAlt)) {
    return null;
  }

  const identity = resolveContactIdentity({
    remoteJid: key.remoteJid,
    remoteJidAlt: key.remoteJidAlt,
  });
  if (!identity.jid) return null;

  const set = { notify: pushName };
  if (identity.lid) set.lid = identity.lid;
  if (identity.phoneNumber) set.phoneNumber = identity.phoneNumber;
  // A verified business name is WhatsApp's own assertion about the account,
  // not a name the sender typed, so it is allowed to fill `name`.
  if (message.verifiedBizName) {
    set.isBusiness = true;
    set.name = message.verifiedBizName;
  }

  return { jid: identity.jid, set };
}

/**
 * `phoneNumber` arrives either bare (`201558250954`) or as a full JID.
 *
 * @param {object} source
 * @returns {string|null}
 */
function phoneJidFrom(source) {
  const raw = source?.phoneNumber;
  if (typeof raw !== "string" || !raw.trim()) return null;
  if (isPhoneJid(raw)) return raw;
  const digits = raw.replace(/\D/g, "");
  return digits ? `${digits}${PN_SUFFIX}` : null;
}

export default {
  contactWriteTarget,
  isIndividualJid,
  isLidJid,
  isPhoneJid,
  pushNameUpdate,
  resolveContactIdentity,
};
