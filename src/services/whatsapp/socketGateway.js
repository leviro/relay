/**
 * The seam between the connection and everything that uses it.
 *
 * `services/whatsapp.js` owns the lifecycle — it decides when a socket exists,
 * when it is replaced, and what generation it belongs to — and used to own
 * everything that *sent* through it too, because both read the same
 * module-level `sock` and `sessionGeneration`. That coupling is the only reason
 * the send adapters lived in the same 2,500-line file.
 *
 * So the lifecycle **publishes** here (one writer, `publishSocket`), and the
 * senders **read** here. This is the arrangement `whatsapp/mediaAgent.js`
 * already uses for the proxy agent, and for the same reason: code that only
 * needs the current socket should not have to import the connection service and
 * gain access to the rest of its state.
 *
 * Three properties travel with it, and all three are load-bearing:
 *
 *  - **Operations are serialised.** One tail promise, so two sends never
 *    interleave against WhatsApp. Not concurrency control for its own sake:
 *    Baileys' socket is stateful, which is also why the queue's concurrency is
 *    capped at 1.
 *  - **A send is pinned to the socket it was built for.** Two sockets exist
 *    briefly during a reconnect, and a message prepared for the old one must
 *    not go out on the new one — that would send it with different credentials
 *    than the caller believed. The generation counter is what makes that
 *    detectable; socket identity alone is not enough.
 *  - **A newsletter goes out by a different route.** Channels need the
 *    plaintext node path, and deciding that here means every sender gets it
 *    without knowing about it.
 */

import {
  encodeNewsletterMessage,
  generateMessageIDV2,
  generateWAMessage,
  isJidNewsletter,
} from "baileys";
import { createLogger } from "../../lib/logger.js";
import {
  enrichNewsletterMedia,
  getMediaTypeAttr,
  uploadNewsletterMedia,
} from "./newsletterMedia.js";

const logger = createLogger("whatsapp-gateway");

/** The live Baileys socket, as last published by the lifecycle. */
let socket = null;

/** The generation that socket belongs to. Bumped by the lifecycle, never here. */
let generation = 0;

/** Serialises every operation against the socket. */
let operationTail = Promise.resolve();

/** Whether the connection is usable. Supplied by the lifecycle. */
let readiness = () => false;

/**
 * Publish the current socket and its generation.
 *
 * Called by `services/whatsapp.js` wherever either changes — when a socket is
 * created, when one is torn down, and when the generation is bumped to orphan
 * in-flight work. There is exactly one writer.
 *
 * @param {object|null} value the live socket, or null
 * @param {number} currentGeneration the lifecycle's session generation
 */
export function publishSocket(value, currentGeneration) {
  socket = value ?? null;
  generation = currentGeneration;
}

/**
 * Teach the gateway how to tell whether the connection is usable.
 *
 * A function rather than a boolean, because the answer is derived from
 * `connectionState` and changes underneath us.
 *
 * @param {() => boolean} predicate
 */
export function setReadinessCheck(predicate) {
  readiness = predicate;
}

/** @returns {object|null} */
export function activeSocket() {
  return socket;
}

/** @returns {number} */
export function currentGeneration() {
  return generation;
}

/** @returns {boolean} */
export function isConnected() {
  return readiness();
}

/**
 * Run `task` after every operation queued before it.
 *
 * `then(task, task)` on purpose: a failed operation must not stop the ones
 * behind it, and the tail swallows its own rejection so the queue never raises
 * an unhandled one.
 *
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export function runWhatsAppOperation(task) {
  const result = operationTail.then(task, task);
  operationTail = result.catch(() => {});
  return result;
}

/**
 * Send `content` to `jid` through the socket that was live when this was
 * called.
 *
 * @param {string} jid
 * @param {object} content Baileys `AnyMessageContent`
 * @param {object} [options] Baileys `MiscMessageGenerationOptions`
 * @returns {Promise<object>} the full WAMessage
 */
export function sendViaSocket(jid, content, options = {}) {
  const capturedGeneration = generation;
  const capturedSocket = socket;
  return runWhatsAppOperation(() => {
    if (
      capturedGeneration !== generation ||
      capturedSocket !== socket ||
      !isConnected()
    ) {
      throw new Error(
        "WhatsApp connection changed before the message was sent",
      );
    }
    return sendThroughSocket(capturedSocket, jid, content, options);
  });
}

/**
 * The actual write, newsletter-aware.
 *
 * @param {object} sock
 * @param {string} jid
 * @param {object} content
 * @param {object} [options]
 */
export async function sendThroughSocket(sock, jid, content, options = {}) {
  if (!isJidNewsletter(jid)) {
    return sock.sendMessage(jid, content, options);
  }

  const userJid = sock.user?.id;
  const messageId = generateMessageIDV2(userJid);

  // Captured from our uploader — Baileys' upload contract has no slot for it.
  let mediaHandle = null;

  const fullMsg = await generateWAMessage(
    jid,
    await enrichNewsletterMedia(content),
    {
      logger,
      userJid,
      messageId,
      upload: async (filePath, uploadOpts) => {
        const res = await uploadNewsletterMedia(sock, filePath, uploadOpts);
        mediaHandle = res.handle;
        return { mediaUrl: res.mediaUrl, directPath: res.directPath };
      },
      ...options,
    },
  );

  const mediatype = getMediaTypeAttr(fullMsg.message);

  await sock.sendNode({
    tag: "message",
    attrs: {
      to: jid,
      id: messageId,
      type: mediatype ? "media" : "text",
      ...(mediaHandle ? { media_id: mediaHandle } : {}),
    },
    content: [
      {
        tag: "plaintext",
        attrs: mediatype ? { mediatype } : {},
        content: encodeNewsletterMessage(fullMsg.message),
      },
    ],
  });

  logger.info(
    { jid, messageId, mediatype, mediaHandle },
    "Sent newsletter message",
  );

  return fullMsg;
}

export default {
  publishSocket,
  setReadinessCheck,
  activeSocket,
  currentGeneration,
  isConnected,
  runWhatsAppOperation,
  sendViaSocket,
  sendThroughSocket,
};
