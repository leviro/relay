/**
 * What a calendar event *means*, separate from how it is drawn.
 *
 * Two very different renderers need the same answers: the month grid, which
 * draws a dot with a one-line title, and the day dialog, which lists cards an
 * operator acts on. Keeping the vocabulary here is what stops the two drifting
 * — a status that is `badge-warning` in one place and `badge-info` in the
 * other reads as two different states of the same message.
 */

/** A channel is not a group, and neither is a status update. */
export const CHAT_KIND_ICONS = {
  person: "fa-user",
  group: "fa-users",
  channel: "fa-bullhorn",
  status: "fa-circle-notch",
  unknown: "fa-comment",
};

/** The badge and icon each job status wears, everywhere it appears. */
export const STATUS_META = {
  scheduled: { badge: "badge-status-active", icon: "fa-clock" },
  pending: { badge: "badge-info", icon: "fa-hourglass-half" },
  processing: { badge: "badge-warning", icon: "fa-spinner" },
  completed: { badge: "badge-success", icon: "fa-circle-check" },
  failed: { badge: "badge-error", icon: "fa-circle-xmark" },
  cancelled: { badge: "badge-neutral", icon: "fa-ban" },
};

/**
 * Who the event is addressed to, in words.
 *
 * The server sends a resolved name or nothing at all — never a JID, a
 * newsletter id or a Telegram chat id, none of which an operator can place.
 * What it does send is the kind of chat, so an unnamed one reads as "Channel"
 * rather than as eighteen digits.
 *
 * @param {object} props an event's `extendedProps`
 * @param {(key: string, values?: object) => string} t
 * @returns {string}
 */
export function eventRecipient(props, t) {
  return props.recipient || t(`chatKind.${props.chatKind || "unknown"}`);
}

/**
 * The job an event's action addresses.
 *
 * A projected recurring occurrence has a synthetic id — it is computed from a
 * recurrence rule, not stored — so it addresses nothing. Its `sourceJobId` is
 * the series' one real row, which is what "cancel this" means for a schedule
 * that repeats.
 *
 * @param {object} props an event's `extendedProps`
 * @returns {string|null}
 */
export function eventJobId(props) {
  return props?.sourceJobId || props?.jobId || null;
}

export default { CHAT_KIND_ICONS, STATUS_META, eventRecipient, eventJobId };
