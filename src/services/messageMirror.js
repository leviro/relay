/**
 * Cross-platform mirroring.
 *
 * When a message is sent to a linked target, the same message is queued for the
 * other platform. Two rules make this safe:
 *
 *  1. **Mirrors never mirror.** A send whose source is already `mirror` is not
 *     mirrored again, so a two-way link cannot ping-pong a message forever.
 *  2. **Mirroring never fails the original.** A Telegram outage must not turn a
 *     delivered WhatsApp message into a failed job, so every error here is
 *     logged and swallowed.
 *
 * Text is stored and mirrored in the canonical markdown form; each platform's
 * own syntax is applied at send time.
 */

import fsp from "node:fs/promises";
import path from "node:path";
import { v4 as uuidv4 } from "uuid";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import {
  recordMirror,
  telegramTargetsFor,
  whatsappTargetsFor,
} from "./channelLinks.js";

const logger = createLogger("message-mirror");

/** Marks a send that exists only because another platform's send did. */
export const MIRROR_SOURCE = "mirror";

/**
 * Copy a media file so each platform's queue owns a path it may delete after
 * sending. Sharing one path would let whichever platform finished first delete
 * the file out from under the other.
 *
 * @param {string|null} mediaPath
 * @returns {Promise<string|null>}
 */
async function copyMediaForMirror(mediaPath) {
  if (!mediaPath) return null;
  try {
    await fsp.mkdir(config.uploadsDir, { recursive: true, mode: 0o700 });
    const destination = path.join(
      config.uploadsDir,
      `${uuidv4()}${path.extname(mediaPath)}`,
    );
    await fsp.copyFile(mediaPath, destination);
    return destination;
  } catch (error) {
    logger.warn(
      { err: error, mediaPath },
      "Could not copy media for mirroring",
    );
    return null;
  }
}

/**
 * Mirror a WhatsApp send to every linked Telegram chat.
 *
 * @param {object} params
 * @param {string} params.jid the WhatsApp target that was sent to
 * @param {string} [params.type]
 * @param {string} [params.text] canonical markdown
 * @param {string} [params.caption] canonical markdown
 * @param {string} [params.mediaPath]
 * @param {string} [params.source] the originating send's source
 * @param {string} [params.jobId]
 * @returns {Promise<{mirrored: number}>}
 */
export async function mirrorToTelegram({
  jid,
  type = "text",
  text,
  caption,
  mediaPath,
  source,
  jobId,
}) {
  if (source === MIRROR_SOURCE) return { mirrored: 0 };

  try {
    const targets = await telegramTargetsFor(jid);
    if (targets.length === 0) return { mirrored: 0 };

    const { addTelegramMessage } = await import("./telegramMessages.js");
    const firedLinks = [];

    for (const target of targets) {
      try {
        await addTelegramMessage({
          chatId: target.telegramChatId,
          type,
          text,
          caption,
          mediaPath: await copyMediaForMirror(mediaPath),
          source: MIRROR_SOURCE,
          mirroredFromJid: jid,
          mirroredFromJobId: jobId,
        });
        firedLinks.push(target.id);
      } catch (error) {
        logger.error(
          { err: error, jid, telegramChatId: target.telegramChatId },
          "Failed to mirror a WhatsApp message to Telegram",
        );
      }
    }

    await recordMirror(firedLinks);
    if (firedLinks.length > 0) {
      logger.info(
        { jid, mirrored: firedLinks.length },
        "WhatsApp message mirrored to Telegram",
      );
    }
    return { mirrored: firedLinks.length };
  } catch (error) {
    // Never let a mirroring problem mark a delivered message as failed.
    logger.error({ err: error, jid }, "Telegram mirroring failed");
    return { mirrored: 0 };
  }
}

/**
 * Mirror a Telegram send to every linked WhatsApp target.
 *
 * @param {object} params
 * @param {string} params.chatId the Telegram chat that was sent to
 * @param {string} [params.type]
 * @param {string} [params.text] canonical markdown
 * @param {string} [params.caption] canonical markdown
 * @param {string} [params.mediaPath]
 * @param {string} [params.source]
 * @param {unknown} [params.scheduleAt]
 * @returns {Promise<{mirrored: number}>}
 */
export async function mirrorToWhatsApp({
  chatId,
  type = "text",
  text,
  caption,
  mediaPath,
  source,
  scheduleAt = null,
}) {
  if (source === MIRROR_SOURCE) return { mirrored: 0 };

  try {
    const targets = await whatsappTargetsFor(chatId);
    if (targets.length === 0) return { mirrored: 0 };

    const { addJob } = await import("./queue.js");
    const firedLinks = [];

    for (const target of targets) {
      try {
        await addJob({
          jid: target.waJid,
          type,
          text: type === "text" ? text : null,
          mediaPath: await copyMediaForMirror(mediaPath),
          caption: type === "text" ? null : caption || text,
          scheduleAt,
          source: MIRROR_SOURCE,
        });
        firedLinks.push(target.id);
      } catch (error) {
        logger.error(
          { err: error, chatId, waJid: target.waJid },
          "Failed to mirror a Telegram message to WhatsApp",
        );
      }
    }

    await recordMirror(firedLinks);
    if (firedLinks.length > 0) {
      logger.info(
        { chatId, mirrored: firedLinks.length },
        "Telegram message mirrored to WhatsApp",
      );
    }
    return { mirrored: firedLinks.length };
  } catch (error) {
    logger.error({ err: error, chatId }, "WhatsApp mirroring failed");
    return { mirrored: 0 };
  }
}

export default { mirrorToTelegram, mirrorToWhatsApp, MIRROR_SOURCE };
