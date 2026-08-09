/**
 * Notification types — what the bell, the browser popup and the push message
 * are all describing.
 *
 * Deliberately its own list rather than a reuse of `WEBHOOK_EVENTS`: those are
 * a public contract with somebody else's integration and cannot be renamed,
 * while these are internal and cover things a webhook never would (a 500 in
 * this app's own UI, a proxy that stopped answering). Some names coincide
 * because the same real-world thing happened; that is not a coupling.
 *
 * `defaultOn` is what a fresh install notifies about. `message.sent` is the one
 * deliberately off: a 5,000-recipient campaign would otherwise raise 5,000
 * popups. Campaign start/finish already covers that story, and an operator who
 * wants every single send can switch it on.
 */

export const NOTIFICATION_TYPES = {
  SESSION_CONNECTED: "session.connected",
  SESSION_DISCONNECTED: "session.disconnected",
  SESSION_QR: "session.qr",
  PROXY_FAILED: "proxy.failed",
  CAMPAIGN_STARTED: "campaign.started",
  CAMPAIGN_COMPLETED: "campaign.completed",
  MESSAGE_SENT: "message.sent",
  MESSAGE_FAILED: "message.failed",
  API_ERROR: "api.error",
  SYSTEM_ERROR: "system.error",
};

export const NOTIFICATION_TYPE_NAMES = Object.values(NOTIFICATION_TYPES);

/** How each type is coloured and, for a popup, how loudly it announces itself. */
export const NOTIFICATION_SEVERITY = {
  [NOTIFICATION_TYPES.SESSION_CONNECTED]: "success",
  [NOTIFICATION_TYPES.SESSION_DISCONNECTED]: "warning",
  [NOTIFICATION_TYPES.SESSION_QR]: "info",
  [NOTIFICATION_TYPES.PROXY_FAILED]: "error",
  [NOTIFICATION_TYPES.CAMPAIGN_STARTED]: "info",
  [NOTIFICATION_TYPES.CAMPAIGN_COMPLETED]: "success",
  [NOTIFICATION_TYPES.MESSAGE_SENT]: "success",
  [NOTIFICATION_TYPES.MESSAGE_FAILED]: "error",
  [NOTIFICATION_TYPES.API_ERROR]: "error",
  [NOTIFICATION_TYPES.SYSTEM_ERROR]: "error",
};

/** Types a fresh install raises. See the note above about `message.sent`. */
export const NOTIFICATION_DEFAULTS = Object.fromEntries(
  NOTIFICATION_TYPE_NAMES.map((name) => [
    name,
    name !== NOTIFICATION_TYPES.MESSAGE_SENT,
  ]),
);

/** Sections the settings page renders, so a new type appears by being added once. */
export const NOTIFICATION_GROUPS = [
  {
    key: "connection",
    types: [
      NOTIFICATION_TYPES.SESSION_CONNECTED,
      NOTIFICATION_TYPES.SESSION_DISCONNECTED,
      NOTIFICATION_TYPES.SESSION_QR,
      NOTIFICATION_TYPES.PROXY_FAILED,
    ],
  },
  {
    key: "messages",
    types: [NOTIFICATION_TYPES.MESSAGE_SENT, NOTIFICATION_TYPES.MESSAGE_FAILED],
  },
  {
    key: "campaigns",
    types: [
      NOTIFICATION_TYPES.CAMPAIGN_STARTED,
      NOTIFICATION_TYPES.CAMPAIGN_COMPLETED,
    ],
  },
  {
    key: "problems",
    types: [NOTIFICATION_TYPES.API_ERROR, NOTIFICATION_TYPES.SYSTEM_ERROR],
  },
];

export default {
  NOTIFICATION_TYPES,
  NOTIFICATION_TYPE_NAMES,
  NOTIFICATION_SEVERITY,
  NOTIFICATION_DEFAULTS,
  NOTIFICATION_GROUPS,
};
