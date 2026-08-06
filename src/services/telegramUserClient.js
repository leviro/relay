/**
 * Telegram personal-account (MTProto) client.
 *
 * Distinct from telegramApi.js, which talks to the Bot API. This owns a live
 * `TelegramClient` connection logged in as a real Telegram account — able to
 * see and send to the account's actual chats, the way telegramApi.js's bot
 * cannot. Like Baileys for WhatsApp, the connection belongs to the worker
 * process (see workers/runtime.js); controllers must go through
 * durable worker commands, never import this module directly.
 *
 * Login is phone number → code → optional 2FA password, matching how the
 * official apps work. Each step is a separate HTTP round trip, so the
 * in-progress attempt (the connected-but-not-yet-signed-in client, the phone
 * number, and the code hash Telegram expects back) lives in `pendingLogin`,
 * a module-level singleton — this app has exactly one operator, so one
 * in-flight login at a time is the correct model, same as the WhatsApp QR
 * flow only ever tracking one pairing attempt.
 */

import bigInt from "big-integer";
import { Api, Logger, sessions, TelegramClient } from "teleproto";
import { LogLevel } from "teleproto/extensions/Logger.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { telegramPresence } from "../lib/presence.js";
import { toEntitySpans } from "../lib/richText.js";
import {
  decryptSessionString,
  encryptSessionString,
} from "../lib/telegramSessionCrypto.js";
import { readVideoMeta } from "../lib/videoMeta.js";
import { TelegramUserChat } from "../models/TelegramUserChat.js";
import {
  clearTelegramUserSession,
  getTelegramUserSession,
  updateTelegramUserSession,
} from "../models/TelegramUserSession.js";

const logger = createLogger("telegram-user-client");

const PENDING_LOGIN_TTL_MS = 5 * 60 * 1000;
/** A profile photo above this size is skipped rather than cached in MongoDB. */
const PROFILE_PHOTO_MAX_BYTES = 512 * 1024;
const ENTITY_CLASS_BY_TYPE = {
  bold: "MessageEntityBold",
  italic: "MessageEntityItalic",
  strike: "MessageEntityStrike",
  code: "MessageEntityCode",
  codeBlock: "MessageEntityPre",
};

/** The live, signed-in client. Null until a login completes (or resumes). */
let client = null;
/** `{ client, phoneNumber, phoneCodeHash, timer }` while a login is mid-flight. */
let pendingLogin = null;
/** Set by initTelegramUserClient(); re-published on every state change. */
let broadcaster = null;

export function setTelegramUserBroadcaster(fn) {
  broadcaster = fn;
}

function publish(event) {
  broadcaster?.(event).catch?.((err) =>
    logger.error({ err }, "Telegram user session broadcast failed"),
  );
}

function getApiCredentials() {
  const { apiId, apiHash } = config.telegram;
  if (!apiId || !apiHash) {
    throw new Error(
      "Telegram personal-account login requires TELEGRAM_API_ID and TELEGRAM_API_HASH (from https://my.telegram.org/apps)",
    );
  }
  return { apiId, apiHash };
}

/**
 * Route the MTProto client's own errors into our logger.
 *
 * Its update loop pings Telegram every 9s and gives the pong 10s to arrive
 * (three attempts). A missed pong throws a bare `Error: TIMEOUT` from deep in
 * `teleproto/client/updates.js` — which the loop then handles itself by
 * reconnecting. It is a routine consequence of a sleeping laptop, a NAT
 * rebind or a slow link, not a failure of ours, so it is logged at `debug`
 * with the reconnect stated; anything else is a real error.
 *
 * The library also prints the raw stack with its own `console.error` on both
 * branches of that catch, regardless of log level, so a `TIMEOUT` trace still
 * reaches stderr. That is the library's noise, not an unhandled rejection —
 * the worker is not at risk from it.
 *
 * @param {import("teleproto").TelegramClient} instance
 * @returns {import("teleproto").TelegramClient} the same instance
 */
function withErrorLogging(instance) {
  instance.onError = async (error) => {
    if (error?.message === "TIMEOUT") {
      logger.debug(
        { err: error },
        "Telegram keepalive ping timed out; the client will reconnect",
      );
      return;
    }
    logger.error({ err: error }, "Telegram user client error");
  };
  return instance;
}

function newClient(sessionString = "") {
  const { apiId, apiHash } = getApiCredentials();
  return withErrorLogging(
    new TelegramClient(
      new sessions.StringSession(sessionString),
      apiId,
      apiHash,
      {
        connectionRetries: 5,
        baseLogger: new Logger(LogLevel.WARN),
      },
    ),
  );
}

function clearPendingTimer() {
  if (pendingLogin?.timer) clearTimeout(pendingLogin.timer);
}

async function abandonPendingLogin() {
  if (!pendingLogin) return;
  clearPendingTimer();
  const stale = pendingLogin;
  pendingLogin = null;
  if (stale.client !== client) {
    await stale.client.disconnect().catch(() => {});
  }
}

/**
 * Resume a previously-saved session at worker boot, mirroring how
 * initWhatsApp() tries to resume a saved Baileys session. Never throws —
 * a resume failure just leaves the account disconnected until the operator
 * logs in again.
 */
export async function initTelegramUserClient() {
  try {
    const doc = await getTelegramUserSession();
    if (!doc?.encryptedSession) return;
    if (!config.telegram.apiId || !config.telegram.apiHash) {
      logger.warn(
        "A Telegram user session is saved but TELEGRAM_API_ID/TELEGRAM_API_HASH are not configured — skipping resume",
      );
      return;
    }

    const sessionString = decryptSessionString(doc.encryptedSession);
    const resumed = newClient(sessionString);
    await resumed.connect();
    if (!(await resumed.isUserAuthorized())) {
      logger.warn("Saved Telegram user session was revoked — clearing it");
      await resumed.disconnect().catch(() => {});
      await clearTelegramUserSession();
      return;
    }

    client = resumed;
    await updateTelegramUserSession({
      isActive: true,
      lastConnectedAt: new Date(),
    });
    logger.info({ username: doc.username }, "Telegram user session resumed");
    publish({ connected: true, ...profileOf(doc) });
  } catch (err) {
    logger.error({ err }, "Failed to resume Telegram user session");
  }
}

function profileOf(doc) {
  return {
    phoneNumber: doc.phoneNumber || null,
    username: doc.username || null,
    firstName: doc.firstName || null,
    lastName: doc.lastName || null,
  };
}

/**
 * @param {string} phoneNumber E.164, e.g. "+201234567890"
 * @returns {Promise<{sent: true, phoneNumber: string}>}
 */
export async function startLogin(phoneNumber) {
  const normalized = String(phoneNumber || "").trim();
  if (!normalized) throw new Error("A phone number is required");

  await abandonPendingLogin();
  const credentials = getApiCredentials();
  const loginClient = newClient("");
  await loginClient.connect();

  let phoneCodeHash;
  try {
    ({ phoneCodeHash } = await loginClient.sendCode(credentials, normalized));
  } catch (err) {
    await loginClient.disconnect().catch(() => {});
    throw err;
  }

  pendingLogin = {
    client: loginClient,
    phoneNumber: normalized,
    phoneCodeHash,
    timer: setTimeout(() => {
      abandonPendingLogin().catch(() => {});
    }, PENDING_LOGIN_TTL_MS),
  };
  publish({ connected: false, pending: true, phoneNumber: normalized });
  return { sent: true, phoneNumber: normalized };
}

/**
 * @param {object} params
 * @param {import("teleproto").TelegramClient} params.client the just-signed-in client
 * @param {Api.TypeUser} params.user
 * @returns {Promise<object>} the connected profile
 */
async function completeLogin({ client: signedInClient, user }) {
  const sessionString = signedInClient.session.save();
  if (client && client !== signedInClient) {
    await client.disconnect().catch(() => {});
  }
  client = signedInClient;
  clearPendingTimer();
  pendingLogin = null;

  const profile = {
    phoneNumber: user.phone ? `+${user.phone}` : null,
    username: user.username || null,
    firstName: user.firstName || null,
    lastName: user.lastName || null,
  };
  await updateTelegramUserSession({
    encryptedSession: encryptSessionString(sessionString),
    userId: String(user.id),
    ...profile,
    isActive: true,
    lastConnectedAt: new Date(),
  });
  logger.info(
    { username: profile.username },
    "Telegram user session connected",
  );
  publish({ connected: true, ...profile });
  return profile;
}

/**
 * @param {string} code the login code Telegram sent
 * @returns {Promise<{connected: true, ...}|{needsPassword: true, hint?: string}>}
 */
export async function submitCode(code) {
  if (!pendingLogin) {
    throw new Error("No Telegram login in progress — start again");
  }
  const { client: loginClient, phoneNumber, phoneCodeHash } = pendingLogin;

  let result;
  try {
    result = await loginClient.invoke(
      new Api.auth.SignIn({
        phoneNumber,
        phoneCodeHash,
        phoneCode: String(code || "").trim(),
      }),
    );
  } catch (err) {
    if (err?.errorMessage === "SESSION_PASSWORD_NEEDED") {
      const passwordInfo = await loginClient.invoke(
        new Api.account.GetPassword(),
      );
      return { needsPassword: true, hint: passwordInfo.hint || null };
    }
    throw err;
  }

  if (!result?.user) {
    throw new Error(
      "This phone number has no Telegram account yet — sign up in the Telegram app first",
    );
  }
  return {
    connected: true,
    ...(await completeLogin({ client: loginClient, user: result.user })),
  };
}

/**
 * @param {string} password the account's 2FA password
 * @returns {Promise<{connected: true, ...}>}
 */
export async function submitPassword(password) {
  if (!pendingLogin) {
    throw new Error("No Telegram login in progress — start again");
  }
  const { client: loginClient } = pendingLogin;
  const credentials = getApiCredentials();

  const user = await loginClient.signInWithPassword(credentials, {
    password: async () => String(password || ""),
    onError: async (err) => {
      throw err;
    },
  });
  return {
    connected: true,
    ...(await completeLogin({ client: loginClient, user })),
  };
}

/**
 * @returns {Promise<object>}
 */
export async function getStatus() {
  const doc = await getTelegramUserSession();
  if (client) {
    const authorized = await client.isUserAuthorized().catch(() => false);
    if (authorized) return { connected: true, ...profileOf(doc) };
  }
  if (pendingLogin) {
    return {
      connected: false,
      pending: true,
      phoneNumber: pendingLogin.phoneNumber,
    };
  }
  return { connected: false };
}

/**
 * @returns {Promise<{loggedOut: true}>}
 */
export async function logout() {
  await abandonPendingLogin();
  if (client) {
    await client.invoke(new Api.auth.LogOut()).catch(() => {});
    await client.disconnect().catch(() => {});
    client = null;
  }
  await clearTelegramUserSession();
  publish({ connected: false });
  return { loggedOut: true };
}

/**
 * Close the transport on worker shutdown without touching the saved
 * session — the next boot's initTelegramUserClient() resumes it, the same
 * way ending the Baileys socket on shutdown doesn't delete its WhatsApp
 * session.
 */
export async function disconnectTelegramUserClient() {
  await abandonPendingLogin();
  if (client) {
    await client.disconnect().catch(() => {});
    client = null;
  }
}

function requireActiveClient() {
  if (!client) {
    throw new Error("Telegram personal account is not connected");
  }
  return client;
}

/** Plain, JSON-safe fields of an Api.TypeInputPeer — see the model doc comment. */
function serializeInputPeer(inputPeer) {
  return {
    className: inputPeer.className,
    userId: inputPeer.userId?.toString(),
    channelId: inputPeer.channelId?.toString(),
    chatId: inputPeer.chatId?.toString(),
    accessHash: inputPeer.accessHash?.toString(),
  };
}

function deserializeInputPeer(stored) {
  const fields = {};
  if (stored.userId) fields.userId = bigInt(stored.userId);
  if (stored.channelId) fields.channelId = bigInt(stored.channelId);
  if (stored.chatId) fields.chatId = bigInt(stored.chatId);
  if (stored.accessHash) fields.accessHash = bigInt(stored.accessHash);
  return new Api[stored.className](fields);
}

/**
 * Refresh the stored dialog list from the live account.
 *
 * @returns {Promise<{count: number}>}
 */
export async function syncDialogs() {
  const activeClient = requireActiveClient();
  const dialogs = await activeClient.getDialogs({ limit: 200 });

  const operations = dialogs
    .filter((dialog) => dialog.id)
    .map((dialog) => ({
      updateOne: {
        filter: { chatId: String(dialog.id) },
        update: {
          $set: {
            type: dialog.isUser
              ? "user"
              : dialog.isChannel
                ? "channel"
                : "group",
            title: dialog.title || dialog.name || null,
            username: dialog.entity?.username || null,
            isBot: Boolean(dialog.isUser && dialog.entity?.bot),
            inputPeer: serializeInputPeer(dialog.inputEntity),
            unreadCount: dialog.unreadCount || 0,
            lastSyncAt: new Date(),
          },
          $setOnInsert: { chatId: String(dialog.id) },
        },
        upsert: true,
      },
    }));

  if (operations.length > 0) {
    await TelegramUserChat.bulkWrite(operations, { ordered: false });
  }
  await updateTelegramUserSession({ lastSyncAt: new Date() });
  logger.info({ count: dialogs.length }, "Telegram user dialogs synced");
  return { count: dialogs.length };
}

/**
 * @returns {Promise<object[]>}
 */
export async function listUserChats() {
  const docs = await TelegramUserChat.find({}).sort({ title: 1 }).lean();
  return docs.map((doc) => ({
    chatId: doc.chatId,
    type: doc.type,
    title: doc.title,
    username: doc.username,
    isBot: Boolean(doc.isBot),
    unreadCount: doc.unreadCount,
  }));
}

/**
 * The chat photo, metadata and — uniquely on this path — real presence.
 *
 * This is the only source in the app that can answer "are they online?". The
 * Bot API has no presence field at all; MTProto carries `UserStatus`, which is
 * the same thing the official clients render, so a personal-account preview
 * can show what Telegram itself would show.
 *
 * @param {string} chatId
 * @returns {Promise<{kind: string, name: string|null, username: string|null,
 *   memberCount: number|null, image: string|null, imageId: string|null,
 *   presence: string|null, presenceSeenAt: Date|null}>}
 */
export async function fetchUserChatProfile(chatId) {
  const activeClient = requireActiveClient();
  const entity = await activeClient.getEntity(await resolvePeer(chatId));

  const kind =
    entity.className === "User"
      ? entity.bot
        ? "bot"
        : "person"
      : entity.className === "Channel" && entity.broadcast
        ? "channel"
        : "group";

  // A bot's status is always `UserStatusEmpty`, and a group has none at all —
  // telegramPresence() returns null for both, which is what keeps the header
  // quiet rather than confidently wrong.
  const presence = kind === "person" ? telegramPresence(entity.status) : null;

  return {
    kind,
    name:
      entity.title ||
      [entity.firstName, entity.lastName].filter(Boolean).join(" ") ||
      (entity.username ? `@${entity.username}` : null),
    username: entity.username ? String(entity.username) : null,
    memberCount: Number(entity.participantsCount) || null,
    image: await downloadEntityPhoto(activeClient, entity),
    // `photoId` changes when the user changes their picture; a chat with no
    // photo has none, and the header falls back to the letter circle.
    imageId: entity.photo?.photoId?.toString?.() ?? null,
    presence: presence?.presence ?? null,
    presenceSeenAt: presence?.seenAt ?? null,
  };
}

/**
 * @param {object} activeClient
 * @param {object} entity
 * @returns {Promise<string|null>} a base64 data URI, or null
 */
async function downloadEntityPhoto(activeClient, entity) {
  if (!entity?.photo) return null;
  try {
    // `isBig: false` is the 160px thumbnail. The header draws it at 36px, so
    // the full-size photo would be bytes cached for nothing.
    const buffer = await activeClient.downloadProfilePhoto(entity, {
      isBig: false,
    });
    if (!buffer || buffer.length === 0) return null;
    if (buffer.length > PROFILE_PHOTO_MAX_BYTES) return null;
    // MTProto profile photos are always JPEG.
    return `data:image/jpeg;base64,${Buffer.from(buffer).toString("base64")}`;
  } catch (error) {
    logger.warn({ err: error }, "Could not download a Telegram profile photo");
    return null;
  }
}

async function resolvePeer(chatId) {
  const chatDoc = await TelegramUserChat.findOne({
    chatId: String(chatId),
  }).lean();
  if (!chatDoc) {
    throw new Error("Unknown Telegram chat — sync your chats again");
  }
  return deserializeInputPeer(chatDoc.inputPeer);
}

/**
 * Send canonical markdown as the connected user — entities are computed
 * structurally from the same parser the bot path renders through
 * (toTelegram()/toEntitySpans() in richText.js), so formatting stays in sync
 * across both send paths without re-deriving Telegram's markdown rules here.
 *
 * Media carries its type because MTProto will not infer it. Sent as a bare
 * file, a video goes out with `duration: 0, w: 1, h: 1` — the client draws a
 * grey box with a download arrow instead of a thumbnail, and Telegram's
 * servers will not generate a preview for something declared one pixel wide.
 *
 * @param {object} params
 * @param {string} params.chatId
 * @param {string} [params.text] canonical markdown
 * @param {string} [params.mediaPath]
 * @param {string} [params.mediaType] image | video | audio | document
 * @returns {Promise<{messageId: number}>}
 */
export async function sendUserMessage({
  chatId,
  text,
  mediaPath,
  mediaType = "document",
}) {
  const activeClient = requireActiveClient();
  const peer = await resolvePeer(chatId);
  const { text: plain, spans } = toEntitySpans(text || "");
  const formattingEntities = spans.map(
    (span) =>
      new Api[ENTITY_CLASS_BY_TYPE[span.type]]({
        offset: span.offset,
        length: span.length,
        ...(span.type === "codeBlock" ? { language: span.language || "" } : {}),
      }),
  );

  const message = await activeClient.sendMessage(peer, {
    message: plain,
    formattingEntities,
    ...(mediaPath ? { file: mediaPath } : {}),
    ...(mediaPath ? await mediaOptions(mediaType, mediaPath) : {}),
  });
  return { messageId: message.id };
}

/**
 * How one media file should be presented, in `sendMessage`'s vocabulary.
 *
 * Note the spelling: `sendMessage` takes **`supportStreaming`** and forwards it
 * to `sendFile`'s `supportsStreaming`. The extra "s" is a silent no-op, and the
 * symptom is a video that plays only after a full download.
 *
 * @param {string} mediaType
 * @param {string} mediaPath
 * @returns {Promise<object>}
 */
async function mediaOptions(mediaType, mediaPath) {
  if (mediaType === "document") return { forceDocument: true };
  if (mediaType !== "video") return { forceDocument: false };

  const meta = await readVideoMeta(mediaPath);
  return {
    forceDocument: false,
    supportStreaming: true,
    // Supplied explicitly because the library's own probe reads neither from
    // an arbitrary MP4. Omitted when the file could not be parsed, so a format
    // we do not understand degrades to the previous behaviour rather than
    // going out with a zeroed attribute that is worse than none.
    ...(meta
      ? {
          attributes: [
            new Api.DocumentAttributeVideo({
              duration: Math.round(meta.durationSeconds) || 0,
              w: meta.width || 1,
              h: meta.height || 1,
              supportsStreaming: true,
            }),
          ],
        }
      : {}),
  };
}

export default {
  setTelegramUserBroadcaster,
  initTelegramUserClient,
  disconnectTelegramUserClient,
  startLogin,
  submitCode,
  submitPassword,
  getStatus,
  logout,
  syncDialogs,
  listUserChats,
  sendUserMessage,
};
