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

  // Worker → API: Local contact validation progress
  CONTACT_VALIDATION: "wa:contact:validation",

  // Worker → API: A Telegram send completed
  TELEGRAM_JOB_COMPLETED: "tg:job:completed",

  // Worker → API: A Telegram send failed
  TELEGRAM_JOB_FAILED: "tg:job:failed",

  // Worker → API: Telegram chat directory changed
  TELEGRAM_SYNC: "tg:sync",

  // Worker → API: Telegram personal-account (MTProto) connection state changed
  TELEGRAM_USER_SESSION: "tgu:session",

  // Worker → API: Telegram campaign recipient progress update (bot or personal)
  TELEGRAM_CAMPAIGN_PROGRESS: "tg:campaign:progress",

  // Worker → API: a scheduled or manual backup started, finished or failed
  BACKUP_PROGRESS: "backup:progress",

  // Either process → API: a notification for the bell, the browser popup and
  // (when configured) FCM. Published by src/services/notifications.js.
  NOTIFICATION_NEW: "notify:new",
};

/**
 * Durable API → Worker command names. Each queued payload is timestamped and
 * HMAC-signed with the application's session secret before the worker accepts
 * it.
 */
export const COMMANDS = {
  CONNECT: "wa:cmd:connect",
  // Drop the live socket and open a new one, keeping the pairing — how a
  // settings change (a new proxy) reaches an already-connected session.
  RECONNECT: "wa:cmd:reconnect",
  TELEGRAM_SYNC: "tg:cmd:sync",
  LOGOUT: "wa:cmd:logout",
  REFRESH: "wa:cmd:refresh",
  VALIDATE_CONTACTS: "wa:cmd:validate-contacts",
  CHECK_JID: "wa:cmd:check-jid",
  DELETE_MESSAGE: "wa:cmd:delete-message",
  EDIT_MESSAGE: "wa:cmd:edit-message",
  // One command for all three platforms: the clients that can answer it all
  // live in the worker, and the caller only knows which platform it wants.
  FETCH_PROFILE: "cmd:fetch-profile",

  // Telegram personal-account (MTProto) login and use
  TELEGRAM_USER_START_LOGIN: "tgu:cmd:start-login",
  TELEGRAM_USER_SUBMIT_CODE: "tgu:cmd:submit-code",
  TELEGRAM_USER_SUBMIT_2FA: "tgu:cmd:submit-password",
  TELEGRAM_USER_LOGOUT: "tgu:cmd:logout",
  TELEGRAM_USER_STATUS: "tgu:cmd:status",
  TELEGRAM_USER_SYNC_DIALOGS: "tgu:cmd:sync-dialogs",
  TELEGRAM_USER_SEND: "tgu:cmd:send",
};

export const COMMAND_QUEUE_NAME = "worker-commands";
export const CONTACT_VALIDATION_QUEUE_NAME = "worker-contact-validation";

/**
 * `lib/secretCrypto.js` purpose for the Telegram 2FA value inside a command.
 * The value is encrypted because finished commands stay in Redis.
 */
export const TELEGRAM_2FA_PURPOSE = "telegram-2fa-command";
