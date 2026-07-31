/**
 * Redis Pub/Sub Channel Names
 * Shared constants between API server and background worker
 */

export const CHANNELS = {
  // Worker → API: WhatsApp session state changed
  SESSION_UPDATE: "wa:session",

  // Worker → API: New QR code available for pairing
  QR_UPDATE: "wa:qr",

  // Worker → API: A WA label was created/updated/synced
  LABEL_SYNCED: "wa:label:synced",

  // Worker → API: A single message job completed
  JOB_COMPLETED: "wa:job:completed",

  // Worker → API: A single message job failed
  JOB_FAILED: "wa:job:failed",

  // Worker → API: Campaign recipient progress update
  CAMPAIGN_PROGRESS: "wa:campaign:progress",

  // Worker → API: Sync progress (contacts/groups)
  SYNC_PROGRESS: "wa:sync:progress",
};

/**
 * API → Worker command channels. Not bridged to Socket.io; only the worker
 * subscribes. Each message body is a JSON object (may be empty `{}`).
 */
export const COMMANDS = {
  CONNECT: "wa:cmd:connect",
  LOGOUT: "wa:cmd:logout",
  REFRESH: "wa:cmd:refresh",
};
