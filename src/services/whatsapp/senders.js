/**
 * Every WhatsApp send adapter: text, media, album, audio, document, URL, poll
 * and native flow.
 *
 * Lifted out of `services/whatsapp.js` once `socketGateway.js` gave the socket
 * and its generation a seam. Before that these read the connection service's
 * module-level `sock` and `sessionGeneration` directly, which is why a file
 * about *connecting* to WhatsApp also held five hundred lines about what a
 * video message's `mimetype` should be.
 *
 * `tests/whatsappSenders.test.js` characterises every function here against a
 * recording socket, field by field. That suite was written before this move and
 * did not change with it, which is the only reason the move is safe: what a
 * recipient receives is the object handed to `sendMessage`, and a dropped
 * `mimetype`, a `ptt` that became false or a lost `albumParentKey` produce no
 * error anywhere.
 *
 * Note which `generateThumbnail` and `getAudioDuration` the newsletter path
 * uses — Baileys' own, not this repository's identically-named look-alikes.
 * See `whatsapp/newsletterMedia.js`.
 */

import fs from "node:fs";
import path from "node:path";
import {
  delay,
  generateMessageIDV2,
  generateWAMessageFromContent,
  isJidGroup,
  isJidNewsletter,
} from "baileys";
import {
  buildInteractiveProto,
  buildPollContent,
  nativeFlowNodes,
} from "../../lib/interactiveMessage.js";
import { createLogger } from "../../lib/logger.js";
import { getContactJidsFromCache } from "../contactsStore.js";
import {
  activeSocket,
  currentGeneration,
  isConnected,
  runWhatsAppOperation,
  sendViaSocket,
} from "./socketGateway.js";

const logger = createLogger("whatsapp-senders");

/**
 * Contacts for a status broadcast, from the cache, always including our own
 * JID so the operator can see their own status.
 *
 * WhatsApp needs the explicit recipient list: a status posted with an empty
 * `statusJidList` is delivered to nobody and reports success.
 *
 * @returns {string[]}
 */
export function getStatusJidListFromStore() {
  const contactJids = getContactJidsFromCache();
  if (contactJids.length <= 1) {
    logger.warn("Status recipient list is empty — nobody will see this status");
  }
  return contactJids;
}

/**
 * Send a text message
 */
export async function sendTextMessage(jid, text) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  const messageContent = { text };
  const sendOptions = {};

  // For status broadcast, we need to specify who can see the status
  if (jid === "status@broadcast") {
    // Get contacts from in-memory store (not database - store has real-time data)
    const statusJidList = getStatusJidListFromStore();

    if (statusJidList.length === 0) {
      logger.warn(
        "No contacts found for status broadcast, status may not be visible",
      );
    }

    sendOptions.statusJidList = statusJidList;
    sendOptions.broadcast = true;
    logger.info(`Sending text status to ${statusJidList.length} contacts`);
  }

  const result = await sendViaSocket(jid, messageContent, sendOptions);
  logger.info(`Text message sent to ${jid}`);
  return result;
}

/**
 * Send a poll.
 *
 * Polls are the one interactive format Baileys builds itself — it generates
 * the message secret that later lets it decrypt votes — so this goes through
 * the ordinary send path rather than `relayMessage`.
 *
 * @param {string} jid
 * @param {{name: string, options: string[], selectableCount?: number}} poll
 * @returns {Promise<object>} the full WAMessage
 */
export async function sendPollMessage(jid, poll) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }
  const result = await sendViaSocket(jid, buildPollContent(poll));
  logger.info({ jid }, "Poll sent");
  return result;
}

/**
 * Send a buttons message or a list menu.
 *
 * Neither can go through `sendMessage`: Baileys' content builder has no sugar
 * for `interactiveMessage`, and its sender never attaches the binary nodes the
 * official client emits. So the message is generated from raw content and
 * relayed by hand with those nodes — `relayMessage`'s `additionalNodes` is a
 * documented option, so this needs no fork and no patch.
 *
 * A missing or malformed node fails **silently**: the message is delivered
 * with the interactive payload stripped and the recipient sees only the body
 * text. There is no error to catch, which is why the node shape is asserted in
 * `tests/interactiveMessage.test.js` rather than trusted.
 *
 * @param {string} jid
 * @param {"buttons"|"list"} type
 * @param {object} payload already normalized by `normalizeInteractivePayload`
 * @returns {Promise<object>} the generated WAMessage
 */
export async function sendInteractiveMessage(jid, type, payload) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }
  // A channel cannot render native flow, and relaying one there produces an
  // empty bubble rather than an error — refuse it where the caller can see it.
  if (isJidNewsletter(jid)) {
    throw new Error(
      "Buttons and list menus cannot be sent to a WhatsApp channel",
    );
  }

  const content = buildInteractiveProto(type, payload);
  const generation = currentGeneration();
  const socket = activeSocket();

  return runWhatsAppOperation(async () => {
    if (
      generation !== currentGeneration() ||
      socket !== activeSocket() ||
      !isConnected()
    ) {
      throw new Error(
        "WhatsApp connection changed before the message was sent",
      );
    }

    const userJid = socket.authState?.creds?.me?.id ?? socket.user?.id;
    if (!userJid) throw new Error("WhatsApp session has no authenticated user");

    const fullMsg = generateWAMessageFromContent(jid, content, {
      userJid,
      messageId: generateMessageIDV2(userJid),
      timestamp: new Date(),
    });

    await socket.relayMessage(jid, fullMsg.message, {
      messageId: fullMsg.key.id,
      additionalAttributes: {},
      additionalNodes: nativeFlowNodes(isJidGroup(jid)),
    });

    logger.info({ jid, type }, "Interactive message sent");
    return fullMsg;
  });
}

/**
 * Send an image message
 */
export async function sendImageMessage(jid, imagePath, caption = "") {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  // Determine mimetype from file extension
  const ext = path.extname(imagePath).toLowerCase();
  const mimetypeMap = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp",
  };
  const mimetype = mimetypeMap[ext] || "image/jpeg";

  // FIX: Use { url: path } instead of readFileSync buffer.
  // Baileys will upload the file via stream — recipients can download correctly.
  const messageContent = {
    image: { url: imagePath },
    caption,
    mimetype,
    width: 1024,
    height: 1024,
  };
  const sendOptions = {};

  if (jid === "status@broadcast") {
    const statusJidList = getStatusJidListFromStore();
    if (statusJidList.length === 0) {
      logger.warn(
        "No contacts found for status broadcast, status may not be visible",
      );
    }
    sendOptions.statusJidList = statusJidList;
    sendOptions.broadcast = true;
    sendOptions.backgroundColor = "#000000";
    sendOptions.font = 1;
    logger.info(`Sending image status to ${statusJidList.length} contacts`);
  }

  const result = await sendViaSocket(jid, messageContent, sendOptions);
  logger.info(`Image message sent to ${jid}`);
  return result;
}

/**
 * Send a video message
 */
export async function sendVideoMessage(jid, videoPath, caption = "") {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  let actualVideoPath = videoPath;

  // For status broadcast, trim video to WhatsApp's 90s status cap.
  if (jid === "status@broadcast") {
    const { trimVideoForStatus } = await import("../../lib/videoProcessor.js");
    actualVideoPath = await trimVideoForStatus(videoPath, 90);
    logger.info(`Using video path for status: ${actualVideoPath}`);
  }

  // FIX: Use { url: path } instead of readFileSync buffer.
  // Determine mimetype from file extension
  const ext = path.extname(actualVideoPath).toLowerCase();
  const mimetypeMap = {
    ".mp4": "video/mp4",
    ".mkv": "video/x-matroska",
    ".avi": "video/x-msvideo",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
  };
  const mimetype = mimetypeMap[ext] || "video/mp4";

  const messageContent = {
    video: { url: actualVideoPath },
    caption,
    mimetype,
  };
  const sendOptions = {};

  if (jid === "status@broadcast") {
    const statusJidList = getStatusJidListFromStore();
    if (statusJidList.length === 0) {
      logger.warn(
        "No contacts found for status broadcast, status may not be visible",
      );
    }
    sendOptions.statusJidList = statusJidList;
    sendOptions.broadcast = true;
    sendOptions.backgroundColor = "#000000";
    logger.info(`Sending video status to ${statusJidList.length} contacts`);
  }

  const result = await sendViaSocket(jid, messageContent, sendOptions);
  logger.info(`Video message sent to ${jid}`);
  return result;
}

/**
 * Send multiple images and/or videos as a grouped album (WhatsApp gallery).
 *
 * Uses the Baileys 7.x album protocol: a parent `albumMessage` carrying
 * `expectedImageCount` / `expectedVideoCount`, followed by one child media
 * message per item that references the parent via `albumParentKey`.
 *
 * @param {string}   jid        - Recipient JID (individual, group, channel, status)
 * @param {string[]} mediaPaths - Absolute file paths, images and/or videos
 * @param {string}   caption    - Caption attached to the first child
 */
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp"]);
const VIDEO_EXTS = new Set([".mp4", ".mkv", ".avi", ".mov", ".webm"]);
const IMAGE_MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
};
const VIDEO_MIME = {
  ".mp4": "video/mp4",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
};

export async function sendMediaAlbum(jid, mediaPaths, caption = "") {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }
  if (!mediaPaths || mediaPaths.length === 0) {
    throw new Error("At least one media path is required for an album");
  }
  if (mediaPaths.length < 2) {
    // baileys requires a minimum of 2 media items for an album
    throw new Error("Album requires at least 2 image/video items");
  }

  // Upstream Baileys does NOT accept `{ album: [...] }` — that array shape was
  // the old fork's. Here `album` is `{ expectedImageCount, expectedVideoCount }`
  // and produces an empty *parent* `albumMessage`; each media item is then sent
  // as its own message carrying `albumParentKey`, which becomes
  // messageContextInfo.messageAssociation.parentMessageKey. Sending every part
  // through sendViaSocket keeps the newsletter fixes (plaintext upload endpoint,
  // media_id, mediatype) applied to album children too.
  const items = mediaPaths.map((p, i) => {
    const ext = path.extname(p).toLowerCase();
    const childCaption = i === 0 && caption ? caption : undefined;
    if (IMAGE_EXTS.has(ext)) {
      return {
        image: { url: p },
        mimetype: IMAGE_MIME[ext],
        caption: childCaption,
      };
    }
    if (VIDEO_EXTS.has(ext)) {
      return {
        video: { url: p },
        mimetype: VIDEO_MIME[ext],
        caption: childCaption,
      };
    }
    throw new Error(`Album supports only images and videos — got ${ext}`);
  });

  const imageCount = items.filter((m) => m.image).length;
  const videoCount = items.filter((m) => m.video).length;

  const parent = await sendViaSocket(jid, {
    album: {
      expectedImageCount: imageCount,
      expectedVideoCount: videoCount,
    },
  });

  const albumParentKey = parent?.key;
  if (!albumParentKey?.id) {
    throw new Error("Album parent message has no key — cannot anchor children");
  }

  // 500 ms between children is a safe balance for albums (small intentional
  // batches). For larger broadcast loops (campaigns), use 1500 ms+ via callers.
  const children = [];
  for (const item of items) {
    children.push(await sendViaSocket(jid, { ...item, albumParentKey }));
    await delay(500);
  }

  logger.info(
    `Album (${imageCount} images, ${videoCount} videos) sent to ${jid}`,
  );
  return { ...parent, albumChildren: children };
}

/**
 * Send an audio message
 * @param {string} jid - Recipient JID
 * @param {string} audioPath - Path to audio file
 * @param {boolean} ptt - Push-to-talk (voice note) mode
 */
export async function sendAudioMessage(jid, audioPath, ptt = false) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  // For status, force ptt to true
  const isStatus = jid === "status@broadcast";
  const actualPtt = isStatus ? true : ptt;

  logger.info(
    `Preparing audio message from ${audioPath} (ptt: ${actualPtt}, isStatus: ${isStatus})`,
  );

  // Import audio converter
  const { convertToOpus, getAudioDuration } = await import(
    "../../lib/audioConverter.js"
  );

  // Convert audio to OGG Opus for WhatsApp compatibility
  logger.info(`Converting audio to OGG Opus format...`);
  const convertedPath = await convertToOpus(audioPath);
  logger.info(`Conversion result: ${convertedPath}`);

  // Get audio duration (required by WhatsApp) - must be integer
  const rawDuration = await getAudioDuration(convertedPath);
  let seconds = Math.ceil(rawDuration) || 1; // Ensure integer, minimum 1

  // For status, enforce 60-second max limit
  if (isStatus && seconds > 60) {
    logger.warn(
      `Status audio duration ${seconds}s exceeds 60s limit, will be trimmed`,
    );
    // Re-convert with duration limit
    const { trimAudioForStatus } = await import("../../lib/audioConverter.js");
    const trimmedPath = await trimAudioForStatus(convertedPath, 60);
    if (trimmedPath !== convertedPath) {
      // Clean up the original converted file
      if (fs.existsSync(convertedPath)) {
        try {
          fs.unlinkSync(convertedPath);
        } catch (_e) {
          /* ignore */
        }
      }
    }
    seconds = 60;
    logger.info(`Audio trimmed to 60 seconds for status`);
  }

  logger.info(`Audio duration: ${seconds} seconds`);

  // Mimetype for Opus audio
  const mimetype = "audio/ogg; codecs=opus";

  logger.info(
    `Sending audio with mimetype: ${mimetype}, duration: ${seconds}s, ptt: ${actualPtt}`,
  );

  // Build message options with URL (more reliable than buffer)
  const messageOptions = {
    audio: { url: convertedPath }, // Use URL for reliability
    mimetype,
    ptt: !!actualPtt, // Voice note mode
    seconds, // Duration - must be integer
  };

  // For status broadcast, add statusJidList and a backgroundColor so the
  // recipient client renders the audio-status bubble. Without
  // backgroundColor the fork (and upstream Baileys) skips computing
  // backgroundArgb on the audioMessage proto, and the status entry never
  // appears for recipients (see Utils/messages.js:167).
  const sendOptions = {};
  if (isStatus) {
    const statusJidList = getStatusJidListFromStore();
    if (statusJidList.length === 0) {
      logger.warn("No contacts found for audio status broadcast");
    }
    sendOptions.statusJidList = statusJidList;
    sendOptions.broadcast = true;
    sendOptions.backgroundColor = "#000000";
    logger.info(`Sending audio status to ${statusJidList.length} contacts`);
  }

  const result = await sendViaSocket(jid, messageOptions, sendOptions);
  logger.info(
    `Audio message sent to ${jid} (mimetype: ${mimetype}, ptt: ${actualPtt}, seconds: ${seconds})`,
  );

  // Clean up converted file AFTER message is sent
  if (convertedPath !== audioPath && fs.existsSync(convertedPath)) {
    try {
      fs.unlinkSync(convertedPath);
      logger.debug(`Cleaned up converted audio: ${convertedPath}`);
    } catch (e) {
      logger.warn(`Failed to cleanup converted audio: ${e.message}`);
    }
  }

  return result;
}

/**
 * Send a document message
 * @param {string} jid - Recipient JID
 * @param {string} documentPath - Path to document file
 * @param {string} caption - Optional caption
 * @param {string} filename - Optional filename to display
 */
export async function sendDocumentMessage(
  jid,
  documentPath,
  caption = "",
  filename = null,
) {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  const displayFilename = filename || path.basename(documentPath);

  // Detect mimetype from extension
  const ext = path.extname(documentPath).toLowerCase();
  const mimetypes = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx":
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx":
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx":
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt": "text/plain",
  };
  const mimetype = mimetypes[ext] || "application/octet-stream";

  const result = await sendViaSocket(jid, {
    document: { url: documentPath },
    mimetype,
    fileName: displayFilename,
    caption,
  });
  logger.info(`Document message sent to ${jid} (${displayFilename})`);
  return result;
}

/**
 * Send message from URL
 */
export async function sendMediaFromUrl(jid, type, url, caption = "") {
  if (!isConnected()) {
    throw new Error("WhatsApp is not connected");
  }

  let message;
  switch (type) {
    case "image":
      message = { image: { url }, caption };
      break;
    case "video":
      message = { video: { url }, caption };
      break;
    case "audio":
      message = { audio: { url }, mimetype: "audio/mpeg" };
      break;
    default:
      throw new Error(`Unsupported media type: ${type}`);
  }

  const result = await sendViaSocket(jid, message);
  logger.info(`${type} message from URL sent to ${jid}`);
  return result;
}
