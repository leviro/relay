/**
 * Outbound webhook event names.
 *
 * Deliberately separate from `CHANNELS` in `channels.js`. Those are internal
 * Redis topics between this app's two processes and can be renamed freely;
 * these are a public contract with somebody else's integration, and renaming
 * one silently stops their automation. Anything published here has to keep its
 * name and its payload shape.
 *
 * Payloads are documented in `docs/API.md` and are flat objects — no Mongoose
 * documents, no message keys, nothing a DTO would strip.
 */

export const WEBHOOK_EVENTS = {
  // Connection lifecycle
  SESSION_CONNECTED: "session.connected",
  SESSION_DISCONNECTED: "session.disconnected",
  SESSION_QR: "session.qr",

  // Single sends
  MESSAGE_SENT: "message.sent",
  MESSAGE_FAILED: "message.failed",
  MESSAGE_DELIVERED: "message.delivered",
  MESSAGE_READ: "message.read",

  // Campaigns
  CAMPAIGN_STARTED: "campaign.started",
  CAMPAIGN_PROGRESS: "campaign.progress",
  CAMPAIGN_COMPLETED: "campaign.completed",
};

/** Every event name, for validating a subscription list. */
export const WEBHOOK_EVENT_NAMES = Object.values(WEBHOOK_EVENTS);

/**
 * Groupings the settings UI renders as sections. Kept here rather than in the
 * client so a new event shows up in the picker by being added once.
 */
export const WEBHOOK_EVENT_GROUPS = [
  {
    key: "session",
    events: [
      WEBHOOK_EVENTS.SESSION_CONNECTED,
      WEBHOOK_EVENTS.SESSION_DISCONNECTED,
      WEBHOOK_EVENTS.SESSION_QR,
    ],
  },
  {
    key: "message",
    events: [
      WEBHOOK_EVENTS.MESSAGE_SENT,
      WEBHOOK_EVENTS.MESSAGE_FAILED,
      WEBHOOK_EVENTS.MESSAGE_DELIVERED,
      WEBHOOK_EVENTS.MESSAGE_READ,
    ],
  },
  {
    key: "campaign",
    events: [
      WEBHOOK_EVENTS.CAMPAIGN_STARTED,
      WEBHOOK_EVENTS.CAMPAIGN_PROGRESS,
      WEBHOOK_EVENTS.CAMPAIGN_COMPLETED,
    ],
  },
];

export const WEBHOOK_QUEUE_NAME = "webhooks";

/**
 * Header names the receiver verifies against. Constants because they appear in
 * the sender, the docs and the Postman collection, and a typo in any one of
 * them is a signature check that silently never runs.
 */
export const WEBHOOK_HEADERS = {
  EVENT: "X-WA-Event",
  DELIVERY: "X-WA-Delivery",
  TIMESTAMP: "X-WA-Timestamp",
  SIGNATURE: "X-WA-Signature",
};
