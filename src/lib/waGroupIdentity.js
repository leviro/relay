/**
 * Resolving this account's place in a group, and turning a Baileys group
 * payload into an update.
 *
 * Two things this file exists to get right, both of which were wrong:
 *
 * **Who am I in this group.** WhatsApp addresses group participants by LID
 * (`<id>@lid`) as often as by phone number, so `participant.id` is often not
 * comparable to `sock.user.id` at all: the PN, when the server sends one,
 * arrives beside it as `participant.phoneNumber`, and this account's own LID
 * is `sock.user.lid`. The device suffix is the other half — `sock.user.id` is
 * `<msisdn>:<device>@s.whatsapp.net` while a participant id never carries a
 * device — so both sides are reduced to `<user>@<domain>` before comparison.
 * The domain is part of the key on purpose: a LID and a phone number that
 * happen to share digits are two different accounts. Getting this wrong made
 * `userIsAdmin` false for every group, which makes `canSend` false for every
 * announcement group the operator actually administers, which drops exactly
 * those groups from the pickers that filter on it.
 *
 * **`groups.update` is a partial.** Baileys emits `{id, subject}` for a
 * rename, `{id, announce}` for a permission flip, `{id, desc}` for a
 * description edit — `Partial<GroupMetadata>`, never a fresh copy. Writing
 * every column on each event blanked the name, the owner, the creation time
 * and the participant count, and reset `isAnnounce` to false, so renaming an
 * announcement group advertised it as sendable. `buildGroupUpdate` writes only
 * the fields the payload carried. Full metadata — anything with a
 * `participants` array, so `groups.upsert`, `groupMetadata()` and
 * `groupFetchAllParticipating()` — stays authoritative and does clear what it
 * omits.
 *
 * `canSend` is derived from two columns a partial update can only ever supply
 * one of, so it is computed by {@link groupUpdatePipeline} inside MongoDB
 * against the stored value of the other. {@link computeCanSend} is the same
 * rule in JavaScript, and the tests hold the two together.
 *
 * Dependency-free on purpose, so it is testable without booting Baileys.
 */

const PN_DOMAIN = "s.whatsapp.net";
const LID_DOMAIN = "lid";
// `c.us` is the pre-multidevice spelling of the phone-number domain and still
// turns up in older payloads; Baileys' own `jidNormalizedUser` folds it too.
const PN_DOMAINS = new Set([PN_DOMAIN, "c.us"]);

/**
 * One account, in a form two payloads can be compared by.
 *
 * @param {unknown} value a JID, or a bare user part
 * @param {string} [fallbackDomain] domain to assume when `value` has none
 * @returns {string|null} `<user>@<domain>`, or null
 */
export function identityKey(value, fallbackDomain = PN_DOMAIN) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const at = trimmed.indexOf("@");
  const rawUser = at === -1 ? trimmed : trimmed.slice(0, at);
  const rawDomain = at === -1 ? fallbackDomain : trimmed.slice(at + 1);

  // `<msisdn>:<device>` and `<user>_<agent>` both address the one account.
  const user = rawUser.split(":")[0].split("_")[0].trim();
  if (!user) return null;

  const domain = PN_DOMAINS.has(rawDomain) ? PN_DOMAIN : rawDomain.trim();
  if (!domain) return null;

  return `${user}@${domain}`;
}

/**
 * Every identity this account answers to.
 *
 * @param {{id?: string, lid?: string}} [user] `sock.user`
 * @returns {Set<string>}
 */
export function selfIdentityKeys(user) {
  const keys = new Set();
  for (const candidate of [user?.id, user?.lid]) {
    const key = identityKey(candidate);
    if (key) keys.add(key);
  }
  return keys;
}

/**
 * Every identity a group participant was described by. A LID-addressed
 * participant carries the phone number alongside it when the server sends one,
 * which is what lets an account with no `sock.user.lid` still find itself.
 *
 * @param {object} participant
 * @returns {Set<string>}
 */
export function participantIdentityKeys(participant) {
  const keys = new Set();
  for (const [value, fallback] of [
    [participant?.id, PN_DOMAIN],
    [participant?.jid, PN_DOMAIN],
    [participant?.phoneNumber, PN_DOMAIN],
    [participant?.lid, LID_DOMAIN],
  ]) {
    const key = identityKey(value, fallback);
    if (key) keys.add(key);
  }
  return keys;
}

/**
 * @param {object} participant
 * @param {Set<string>} selfKeys
 * @returns {boolean}
 */
export function isSelfParticipant(participant, selfKeys) {
  if (!selfKeys?.size) return false;
  for (const key of participantIdentityKeys(participant)) {
    if (selfKeys.has(key)) return true;
  }
  return false;
}

/**
 * @param {object} participant
 * @returns {boolean}
 */
export function participantIsAdmin(participant) {
  const admin = participant?.admin;
  return admin === "admin" || admin === "superadmin";
}

/**
 * @param {object[]|undefined} participants
 * @param {Set<string>} selfKeys
 * @returns {boolean|null} null when the payload carried no participant list —
 *   which is not the same answer as "not an admin". A partial update has to
 *   leave the stored verdict alone rather than overwrite it with a guess.
 */
export function resolveUserIsAdmin(participants, selfKeys) {
  if (!Array.isArray(participants)) return null;
  const me = participants.find((p) => isSelfParticipant(p, selfKeys));
  return me ? participantIsAdmin(me) : false;
}

/**
 * An announcement group accepts messages from its admins only; every other
 * group accepts them from anyone.
 *
 * @param {boolean|null|undefined} isAnnounce
 * @param {boolean|null|undefined} userIsAdmin
 * @returns {boolean}
 */
export function computeCanSend(isAnnounce, userIsAdmin) {
  return isAnnounce ? Boolean(userIsAdmin) : true;
}

/**
 * The update itself, as an aggregation pipeline.
 *
 * It has to be a pipeline rather than a `$set`: `canSend` is a function of
 * `isAnnounce` and `userIsAdmin`, and a partial `groups.update` carries at
 * most one of the two, so only the server can see the other one's stored
 * value. The second stage runs on the first stage's output, so it reads the
 * values this write just applied. `$$NOW` keeps the timestamps here as well,
 * since Mongoose cannot add them to a pipeline update.
 *
 * @param {Record<string, unknown>} fields
 * @returns {object[]}
 */
export function groupUpdatePipeline(fields) {
  return [
    { $set: { ...fields, updatedAt: "$$NOW" } },
    {
      $set: {
        createdAt: { $ifNull: ["$createdAt", "$$NOW"] },
        canSend: {
          $cond: [
            { $ifNull: ["$isAnnounce", false] },
            { $ifNull: ["$userIsAdmin", false] },
            true,
          ],
        },
      },
    },
  ];
}

/**
 * What a group payload actually says, and nothing else.
 *
 * @param {object} group a `GroupMetadata` or a `Partial<GroupMetadata>`
 * @param {Set<string>} selfKeys from {@link selfIdentityKeys}
 * @returns {{jid: string, fields: Record<string, unknown>,
 *   isFullMetadata: boolean}|null} null when the payload names no group
 */
export function buildGroupUpdate(group, selfKeys) {
  const jid = typeof group?.id === "string" ? group.id.trim() : "";
  if (!jid) return null;

  const isFullMetadata = Array.isArray(group.participants);
  const fields = {};
  // Absent means "not mentioned" in a partial and "cleared" in full metadata.
  const put = (key, value) => {
    if (value !== undefined) fields[key] = value;
    else if (isFullMetadata) fields[key] = null;
  };

  const subject = text(group.subject ?? group.name);
  put("subject", subject);
  put("name", subject);
  put("description", text(group.desc ?? group.description));
  put("owner", text(group.owner ?? group.ownerPn));
  put("creationTime", finite(group.creation ?? group.creationTime));

  const size =
    finite(group.size) ??
    (isFullMetadata ? group.participants.length : undefined);
  if (size !== undefined) fields.participantsCount = size;

  if (typeof group.announce === "boolean") fields.isAnnounce = group.announce;
  else if (isFullMetadata) fields.isAnnounce = false;

  if (typeof group.restrict === "boolean") fields.isRestrict = group.restrict;
  else if (isFullMetadata) fields.isRestrict = false;

  const userIsAdmin = resolveUserIsAdmin(group.participants, selfKeys);
  if (userIsAdmin !== null) fields.userIsAdmin = userIsAdmin;

  return { jid, fields, isFullMetadata };
}

/**
 * Baileys 7 reports group participants as objects, not as JID strings, so a
 * log line that joins them prints `[object Object]` for each one.
 *
 * @param {object|string} participant
 * @returns {string}
 */
export function participantLabel(participant) {
  if (typeof participant === "string") return participant;
  return (
    participant?.id ?? participant?.phoneNumber ?? participant?.lid ?? "unknown"
  );
}

/**
 * @param {unknown} value
 * @returns {string|null|undefined} undefined when absent, null when cleared
 */
function text(value) {
  if (value === undefined || value === null) return undefined;
  const trimmed = String(value).trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * @param {unknown} value
 * @returns {number|undefined}
 */
function finite(value) {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export default {
  buildGroupUpdate,
  computeCanSend,
  groupUpdatePipeline,
  identityKey,
  isSelfParticipant,
  participantIdentityKeys,
  participantIsAdmin,
  participantLabel,
  resolveUserIsAdmin,
  selfIdentityKeys,
};
