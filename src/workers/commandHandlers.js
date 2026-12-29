/**
 * What each durable worker command does.
 *
 * This was a 175-line `switch` inside `startWorkerRuntime` at a cyclomatic
 * complexity of 53, sharing a scope with six BullMQ workers, a Redis
 * publisher, a nonce cache and the runtime's shutdown handle. Adding a command
 * meant editing that function; reading one meant reading all of them; and none
 * of it could be exercised without standing up the whole runtime.
 *
 * A registry instead: `command → handler`, where a handler receives the
 * verified payload and the few pieces of runtime it actually needs. Two
 * properties follow that the `switch` did not have — a command's argument
 * checking sits next to the command, and `startWorkerRuntime` no longer knows
 * what any of them do.
 *
 * **Validation is not optional here.** These arrive from the API process over
 * Redis; `verifySignedCommand` proves the payload was minted by this
 * installation and is not a replay, and nothing more. What is *in* it is still
 * whatever the caller sent, so each handler checks its own arguments before
 * acting on them.
 */

import {
  CHANNELS,
  COMMANDS,
  TELEGRAM_2FA_PURPOSE,
} from "../events/channels.js";

/**
 * @typedef {object} CommandContext
 * @property {object} data the verified command payload
 * @property {import("bullmq").Job} job
 * @property {object} publisher a Redis client for announcing results
 * @property {(message: string) => void} [log]
 */

/** @param {unknown} value @returns {boolean} */
const isNonEmptyString = (value) =>
  typeof value === "string" && value.length > 0;

/**
 * Each entry is `command → (context) => Promise<result>`.
 *
 * A handler's return value becomes the BullMQ job's result, which is what the
 * API process reads back when it awaited the command.
 */
export const commandHandlers = {
  async [COMMANDS.CONNECT]() {
    const { startConnection } = await import("../services/whatsapp.js");
    await startConnection(true);
    return null;
  },

  async [COMMANDS.RECONNECT]() {
    // Drops the socket and opens a new one *keeping the pairing* — no QR.
    // `startConnection` returns the existing socket when one is up, so it
    // cannot apply a changed setting to a live session; this can.
    const { reconnect } = await import("../services/whatsapp.js");
    await reconnect();
    return null;
  },

  async [COMMANDS.LOGOUT]() {
    const { deleteSession } = await import("../services/whatsapp.js");
    await deleteSession();
    return null;
  },

  async [COMMANDS.REFRESH]() {
    const { refreshData } = await import("../services/whatsapp.js");
    await refreshData();
    return null;
  },

  async [COMMANDS.TELEGRAM_SYNC]({ publisher }) {
    const { getActiveToken } = await import("../services/telegramApi.js");
    const token = await getActiveToken();
    if (!token) throw new Error("Telegram is not connected");
    // `getUpdates` is destructive — it acknowledges what it reads — which is
    // why a sync is a durable command rather than something the API does
    // inline and might repeat.
    const { syncFromUpdates } = await import(
      "../services/telegramDirectory.js"
    );
    const summary = await syncFromUpdates(token);
    await publisher.publish(
      CHANNELS.TELEGRAM_SYNC,
      JSON.stringify({ ...summary, syncedAt: new Date().toISOString() }),
    );
    return summary;
  },

  async [COMMANDS.VALIDATE_CONTACTS]({ data, job, publisher, log }) {
    const contactIds = data?.contactIds;
    if (
      !Array.isArray(contactIds) ||
      contactIds.length === 0 ||
      contactIds.length > 1000 ||
      contactIds.some((id) => typeof id !== "string")
    ) {
      throw new Error("Invalid contact validation request");
    }
    log?.(`Processing ${contactIds.length} contact validations`);
    const { processContactValidationJob } = await import(
      "./contactValidationProcessor.js"
    );
    return processContactValidationJob(job, contactIds, publisher);
  },

  async [COMMANDS.CHECK_JID]({ data }) {
    if (!isNonEmptyString(data?.jid)) {
      throw new Error("Invalid JID check request");
    }
    const { isOnWhatsApp } = await import("../services/whatsapp.js");
    return { exists: await isOnWhatsApp(data.jid) };
  },

  async [COMMANDS.DELETE_MESSAGE]({ data }) {
    const { jid, messageKey } = data ?? {};
    if (!isNonEmptyString(jid) || !messageKey?.id) {
      throw new Error("Invalid message deletion request");
    }
    const { deleteMessage } = await import("../services/whatsapp.js");
    await deleteMessage(jid, messageKey);
    return { deleted: true };
  },

  async [COMMANDS.EDIT_MESSAGE]({ data }) {
    const { jid, messageKey, text } = data ?? {};
    if (!isNonEmptyString(jid) || !messageKey?.id || !text) {
      throw new Error("Invalid message edit request");
    }
    const { editMessage } = await import("../services/whatsapp.js");
    await editMessage(jid, messageKey, text);
    return { edited: true };
  },

  async [COMMANDS.FETCH_PROFILE]({ data }) {
    const { platform, peerId } = data ?? {};
    if (!isNonEmptyString(platform) || !isNonEmptyString(peerId)) {
      throw new Error("Invalid profile request");
    }
    const { fetchAndStoreProfile } = await import(
      "../services/recipientProfile.js"
    );
    return fetchAndStoreProfile({ platform, peerId });
  },

  async [COMMANDS.TELEGRAM_USER_START_LOGIN]({ data }) {
    const { startLogin } = await import("../services/telegramUserClient.js");
    return startLogin(data?.phoneNumber);
  },

  async [COMMANDS.TELEGRAM_USER_SUBMIT_CODE]({ data }) {
    const { submitCode } = await import("../services/telegramUserClient.js");
    return submitCode(data?.code);
  },

  async [COMMANDS.TELEGRAM_USER_SUBMIT_2FA]({ data }) {
    const { submitPassword } = await import(
      "../services/telegramUserClient.js"
    );
    const { decryptSecret } = await import("../lib/secretCrypto.js");
    return submitPassword(
      decryptSecret(data?.encryptedPassword, TELEGRAM_2FA_PURPOSE),
    );
  },

  async [COMMANDS.TELEGRAM_USER_LOGOUT]() {
    const { logout } = await import("../services/telegramUserClient.js");
    return logout();
  },

  async [COMMANDS.TELEGRAM_USER_STATUS]() {
    const { getStatus } = await import("../services/telegramUserClient.js");
    return getStatus();
  },

  async [COMMANDS.TELEGRAM_USER_SYNC_DIALOGS]() {
    const { syncDialogs } = await import("../services/telegramUserClient.js");
    return syncDialogs();
  },

  async [COMMANDS.TELEGRAM_USER_SEND]({ data }) {
    const { chatId, text, mediaPath } = data ?? {};
    if (!isNonEmptyString(chatId)) {
      throw new Error("A Telegram chat is required");
    }
    const { sendUserMessage } = await import(
      "../services/telegramUserClient.js"
    );
    return sendUserMessage({ chatId, text, mediaPath });
  },
};

export default { commandHandlers };
