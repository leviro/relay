/**
 * Finding a recipient without shipping the whole directory to the browser.
 *
 * Every page with a recipient picker used to load *every* contact, group,
 * channel and Telegram chat the account has, on every visit, and filter them in
 * JavaScript as the operator typed. On a small account that is invisible; on a
 * real one it is a query with no bound, a sort with no bound, a JSON response
 * with no bound and a React list with no bound, all growing linearly with how
 * successful the account is — and all of it discarded the moment they picked
 * one row.
 *
 * So the search happens where the index is. Each kind is one bounded query
 * returning a slim option — a value, a label, a line of context — because that
 * is the whole of what a picker renders.
 *
 * **Why a regex and not a text index.** Operators search by fragments: part of
 * a name, the middle of a phone number, a `@username` without the `@`. A
 * MongoDB text index matches whole words and word prefixes, so it would miss
 * exactly those. A case-insensitive regex is a scan, but a scan bounded by
 * `limit` over a collection of thousands is a few milliseconds — and the
 * alternative it replaces was sending the entire collection over HTTP.
 */

import { TelegramChat } from "../models/TelegramChat.js";
import { TelegramUserChat } from "../models/TelegramUserChat.js";
import { WaChannel } from "../models/WaChannel.js";
import { WaContact } from "../models/WaContact.js";
import { WaGroup } from "../models/WaGroup.js";

/** What one request may return. A picker shows a page, never a directory. */
export const SEARCH_LIMIT = 50;
export const MAX_SEARCH_LIMIT = 200;

/** The kinds a picker can ask for. */
export const RECIPIENT_KINDS = [
  "contact",
  "group",
  "channel",
  "telegram_chat",
  "telegram_user_chat",
];

/**
 * A user-typed fragment as a safe case-insensitive regex.
 *
 * Escaped, because an operator pasting a phone number with a `+` would
 * otherwise produce `+` as a quantifier and an invalid-regex error; and length
 * -capped, because a regex built from an unbounded string is the ReDoS shape
 * even without nested quantifiers.
 *
 * @param {unknown} value
 * @returns {RegExp|null}
 */
export function searchPattern(value) {
  const raw = String(value ?? "")
    .trim()
    .slice(0, 100);
  if (!raw) return null;
  return new RegExp(raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

/**
 * @param {number|string|undefined} value
 * @returns {number}
 */
function boundedLimit(value) {
  const limit = Number(value) || SEARCH_LIMIT;
  return Math.min(Math.max(1, limit), MAX_SEARCH_LIMIT);
}

/**
 * A keyset cursor over `(sortField, _id)`.
 *
 * Keyset rather than `skip`, for the usual reason and one specific to a
 * directory: rows are written by a background sync while somebody is paging,
 * and an offset would show them a row twice or not at all.
 *
 * @param {string|undefined} cursor
 * @param {string} field
 * @returns {object|null}
 */
function cursorFilter(cursor, field) {
  if (!cursor) return null;
  let decoded;
  try {
    decoded = JSON.parse(Buffer.from(String(cursor), "base64url").toString());
  } catch {
    return null; // A cursor we did not mint is treated as no cursor.
  }
  if (!decoded?.id) return null;
  const after = decoded.v ?? null;
  return {
    $or: [
      { [field]: { $gt: after } },
      { [field]: after, _id: { $gt: decoded.id } },
    ],
  };
}

/**
 * @param {object|null} last
 * @param {string} field
 * @returns {string|null}
 */
function nextCursor(last, field) {
  if (!last) return null;
  return Buffer.from(
    JSON.stringify({ v: last[field] ?? null, id: String(last._id) }),
  ).toString("base64url");
}

/**
 * The campaign picker separates broadcast channels from ordinary chats, and
 * both Telegram sources spell that the same way. Applied in the query rather
 * than after it, or "channels" would show one page of mixed rows with the
 * chats removed.
 */
const TELEGRAM_SUB_FILTERS = {
  channel: { type: "channel" },
  chat: { type: { $ne: "channel" } },
};

/**
 * Every kind, described once: which collection, which fields are searched,
 * what a row looks like to a picker.
 *
 * Keeping them in one table is what stops the four pickers drifting into four
 * slightly different search behaviours.
 */
const KINDS = {
  contact: {
    model: () => WaContact,
    sortField: "name",
    // `jid` is included so pasting a full JID finds the contact it names.
    fields: ["name", "notify", "phoneNumber", "jid"],
    projection: { name: 1, notify: 1, phoneNumber: 1, jid: 1 },
    // The WhatsApp system account cannot be messaged, and a row with no name
    // at all cannot be recognized in a list.
    baseFilter: {
      jid: { $ne: "0@s.whatsapp.net" },
      $or: [{ name: { $nin: [null, ""] } }, { notify: { $nin: [null, ""] } }],
    },
    toOption: (doc) => ({
      value: doc.jid,
      label: doc.name || doc.notify || doc.phoneNumber || localPart(doc.jid),
      meta: doc.phoneNumber || null,
    }),
  },
  group: {
    model: () => WaGroup,
    sortField: "name",
    fields: ["name", "subject", "jid"],
    projection: { name: 1, subject: 1, jid: 1, participantsCount: 1 },
    // Offering a group this account cannot post in is offering a send
    // WhatsApp will refuse.
    baseFilter: { canSend: { $ne: false } },
    toOption: (doc) => ({
      value: doc.jid,
      label: doc.name || doc.subject || localPart(doc.jid),
      meta: doc.participantsCount ? String(doc.participantsCount) : null,
    }),
  },
  channel: {
    model: () => WaChannel,
    sortField: "name",
    fields: ["name", "jid"],
    projection: { name: 1, jid: 1, subscriberCount: 1 },
    baseFilter: { role: { $in: ["ADMIN", "OWNER"] } },
    toOption: (doc) => ({
      value: doc.jid,
      label: doc.name || localPart(doc.jid),
      meta: doc.subscriberCount ? String(doc.subscriberCount) : null,
    }),
  },
  telegram_chat: {
    model: () => TelegramChat,
    sortField: "title",
    fields: ["title", "username", "firstName", "chatId"],
    projection: { title: 1, username: 1, firstName: 1, chatId: 1, type: 1 },
    // Offering a chat the bot cannot post to is offering a send Telegram will
    // refuse — the same rule the WhatsApp group filter applies.
    baseFilter: { isActive: true, canPost: { $ne: false } },
    subFilters: TELEGRAM_SUB_FILTERS,
    toOption: (doc) => ({
      value: String(doc.chatId),
      label: doc.title || doc.firstName || doc.username || String(doc.chatId),
      meta: doc.username ? `@${doc.username}` : (doc.type ?? null),
    }),
  },
  telegram_user_chat: {
    model: () => TelegramUserChat,
    sortField: "title",
    fields: ["title", "username", "chatId"],
    projection: { title: 1, username: 1, chatId: 1, type: 1 },
    baseFilter: {},
    subFilters: TELEGRAM_SUB_FILTERS,
    toOption: (doc) => ({
      value: String(doc.chatId),
      label: doc.title || doc.username || String(doc.chatId),
      meta: doc.username ? `@${doc.username}` : (doc.type ?? null),
    }),
  },
};

/** @param {string|undefined} jid */
function localPart(jid) {
  return String(jid ?? "").split("@")[0];
}

/**
 * One page of recipients of one kind.
 *
 * @param {object} options
 * @param {string} options.kind one of {@link RECIPIENT_KINDS}
 * @param {string} [options.query] the typed fragment
 * @param {number} [options.limit]
 * @param {string} [options.cursor] from a previous page's `nextCursor`
 * @param {string} [options.subKind] a kind-specific narrowing — today only
 *   Telegram's channel/chat split, which the campaign picker's tabs need
 *   applied in the query rather than to the page it received
 * @returns {Promise<{kind: string, options: object[], nextCursor: string|null}>}
 */
export async function searchRecipients({
  kind,
  query,
  limit,
  cursor,
  subKind,
} = {}) {
  const spec = KINDS[kind];
  if (!spec) throw new Error(`Unknown recipient kind: ${kind}`);

  const size = boundedLimit(limit);
  const pattern = searchPattern(query);
  const conditions = [spec.baseFilter];
  const narrowing = subKind ? spec.subFilters?.[subKind] : null;
  if (narrowing) conditions.push(narrowing);
  if (pattern) {
    conditions.push({
      $or: spec.fields.map((field) => ({ [field]: pattern })),
    });
  }
  const after = cursorFilter(cursor, spec.sortField);
  if (after) conditions.push(after);

  const filter = conditions.filter(
    (condition) => Object.keys(condition).length > 0,
  );

  const docs = await spec
    .model()
    .find(filter.length ? { $and: filter } : {}, spec.projection)
    // `_id` breaks ties, or a keyset cursor over a non-unique name cannot
    // reliably resume.
    .sort({ [spec.sortField]: 1, _id: 1 })
    .limit(size)
    .lean();

  return {
    kind,
    options: docs.map(spec.toOption),
    // Absent when the page came back short, so a picker knows it has reached
    // the end rather than asking for one more empty page.
    nextCursor:
      docs.length === size ? nextCursor(docs.at(-1), spec.sortField) : null,
  };
}

/**
 * How many rows each kind holds, for the "showing 50 of 5,300" line that tells
 * an operator to type rather than scroll.
 *
 * @param {string[]} [kinds]
 * @returns {Promise<Record<string, number>>}
 */
export async function countRecipients(kinds = RECIPIENT_KINDS) {
  const entries = await Promise.all(
    kinds
      .filter((kind) => KINDS[kind])
      .map(async (kind) => {
        const spec = KINDS[kind];
        const filter = Object.keys(spec.baseFilter).length
          ? spec.baseFilter
          : {};
        return [kind, await spec.model().countDocuments(filter)];
      }),
  );
  return Object.fromEntries(entries);
}

export default {
  searchRecipients,
  countRecipients,
  searchPattern,
  RECIPIENT_KINDS,
  SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
};
