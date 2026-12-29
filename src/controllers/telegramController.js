/**
 * Telegram HTTP handlers: bot setup, chat directory, link rules, sends and
 * the cross-platform message preview.
 */

import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import {
  TELEGRAM_ACCOUNT_PROJECTION,
  TELEGRAM_USER_CHAT_PROJECTION,
  toTelegramAccountDto,
  toTelegramUserChatDtoList,
} from "../dto/index.js";
import { COMMANDS, TELEGRAM_2FA_PURPOSE } from "../events/channels.js";
import { config } from "../lib/config.js";
import {
  MALFORMED_INTERACTIVE,
  parseInteractiveField,
  replacedUploads,
  uploadedFiles,
} from "../lib/editRequest.js";
import { cleanupFiles } from "../lib/fileCleanup.js";
import { createLogger } from "../lib/logger.js";
import {
  sendError,
  sendSuccess,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { renderPreview } from "../lib/richText.js";
import { encryptSecret } from "../lib/secretCrypto.js";
import { mimeTypeFilter } from "../lib/uploadErrors.js";
import { writeAudit } from "../models/AuditLog.js";
import {
  decryptStoredBotToken,
  getTelegramAccount,
  TelegramAccount,
  updateTelegramAccount,
} from "../models/TelegramAccount.js";
import { TelegramUserChat } from "../models/TelegramUserChat.js";
import { addWorkerCommand, runWorkerCommand } from "../queues/commandQueue.js";
import {
  deleteLink,
  listLinks,
  updateLink,
  upsertLink,
  upsertLinks,
  whatsappTargetsFor,
} from "../services/channelLinks.js";
import { isTrue } from "../services/compose/composePlan.js";
import { createMediaClaim } from "../services/compose/mediaClaim.js";
import { tokenHintOf, verifyToken } from "../services/telegramApi.js";
import {
  addChatManually,
  listChats,
  removeChat,
} from "../services/telegramDirectory.js";
import {
  addTelegramMessage,
  cancelTelegramMessage,
  editTelegramMessage,
  getTelegramStats,
  listTelegramMessages,
  rescheduleTelegramMessage,
} from "../services/telegramMessages.js";

const logger = createLogger("telegram-controller");

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(config.uploadsDir)) {
      fs.mkdirSync(config.uploadsDir, { recursive: true, mode: 0o700 });
    }
    cb(null, config.uploadsDir);
  },
  filename: (_req, file, cb) =>
    cb(null, `${uuidv4()}${path.extname(file.originalname)}`),
});

export const uploadTelegramMedia = multer({
  storage,
  limits: { fileSize: config.upload.maxFileSize },
  // The declared type; the bytes are checked afterwards by
  // `handleUploadErrors`, since this filter only sees a client-written header.
  fileFilter: mimeTypeFilter(),
});

function actorOf(req) {
  return req.user?.username || "admin";
}

/**
 * GET /api/telegram — bot status, chats, links and queue stats
 */
export async function showTelegram(req, res) {
  try {
    const [account, chats, links, stats] = await Promise.all([
      TelegramAccount.findOne(
        { key: "default" },
        TELEGRAM_ACCOUNT_PROJECTION,
      ).lean(),
      listChats(),
      listLinks(),
      getTelegramStats(),
    ]);

    res.json({
      success: true,
      data: {
        user: req.user,
        account: toTelegramAccountDto(account) ?? {
          configured: false,
          isActive: false,
        },
        chats,
        links,
        stats,
        // Whether the personal-account (MTProto) login path can be offered at
        // all — not whether it's currently connected, just whether the server
        // has credentials for it. No secret is exposed, only this boolean.
        personalAccountAvailable: Boolean(
          config.telegram.apiId && config.telegram.apiHash,
        ),
      },
    });
  } catch (err) {
    logger.error({ err }, "showTelegram error");
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/telegram/connect — verify and store a bot token
 *
 * The token is verified against getMe before being stored, so a typo is
 * rejected at setup rather than silently failing on the first send.
 */
export async function connectBot(req, res) {
  try {
    const token = String(req.body.botToken || "").trim();
    if (!token) return sendValidationError(res, ["A bot token is required"]);

    const bot = await verifyToken(token);
    const account = await updateTelegramAccount({
      botToken: token,
      tokenHint: tokenHintOf(token),
      botId: bot.id,
      botUsername: bot.username,
      botName: bot.name,
      isActive: true,
      lastVerifiedAt: new Date(),
    });

    await writeAudit({
      user: actorOf(req),
      action: "telegram.connect",
      category: "settings",
      // The token is never recorded, only which bot it belongs to.
      details: { botUsername: bot.username, botId: bot.id },
    });

    return sendSuccess(
      res,
      { account: toTelegramAccountDto(account) },
      `Connected as @${bot.username}`,
    );
  } catch (err) {
    logger.error({ err: err.message }, "connectBot failed");
    return sendError(res, err.message, 400);
  }
}

/**
 * POST /api/telegram/disconnect — forget the token
 */
export async function disconnectBot(req, res) {
  try {
    await updateTelegramAccount({
      botToken: null,
      tokenHint: null,
      isActive: false,
    });
    await writeAudit({
      user: actorOf(req),
      action: "telegram.disconnect",
      category: "settings",
    });
    return sendSuccess(res, null, "Telegram disconnected");
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/telegram/sync — discover chats from pending updates
 *
 * Queued as a durable worker command rather than run inline: `getUpdates` is
 * destructive (acknowledging an offset drops those updates permanently), so it
 * must happen in exactly one process.
 */
export async function syncChats(_req, res) {
  try {
    const account = await getTelegramAccount();
    if (!account?.isActive) {
      return sendError(res, "Telegram is not connected", 400);
    }
    const job = await addWorkerCommand(COMMANDS.TELEGRAM_SYNC);
    return res.status(202).json({
      success: true,
      data: { jobId: job.id },
      message:
        "Chat sync queued. A chat appears once someone messages the bot or the bot is added to a group or channel.",
    });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * GET /api/telegram/chats
 */
export async function getChats(req, res) {
  try {
    const chats = await listChats({
      search: req.query.search,
      type: req.query.type,
      activeOnly: req.query.activeOnly === "true",
    });
    return sendSuccess(res, { chats });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/telegram/chats — add a chat by id or @username
 */
export async function addChat(req, res) {
  try {
    const account = await getTelegramAccount();
    if (!account?.isActive) {
      return sendError(res, "Telegram is not connected", 400);
    }
    const token = decryptStoredBotToken(account);
    const chat = await addChatManually(token, req.body.identifier);
    return sendSuccess(res, { chat }, `Added ${chat.label}`);
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * DELETE /api/telegram/chats/:chatId
 */
export async function deleteChat(req, res) {
  try {
    const removed = await removeChat(req.params.chatId);
    if (!removed) return sendError(res, "Chat not found", 404);
    return sendSuccess(res, null, "Chat removed");
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * GET /api/telegram/links
 */
export async function getLinks(req, res) {
  try {
    const links = await listLinks({
      waJid: req.query.waJid,
      telegramChatId: req.query.telegramChatId,
    });
    return sendSuccess(res, { links });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/telegram/links — create or update a mirroring rule
 */
export async function saveLinks(req, res) {
  try {
    const { links, errors } = await upsertLinks({
      whatsapp: Array.isArray(req.body.whatsapp) ? req.body.whatsapp : [],
      telegram: Array.isArray(req.body.telegram) ? req.body.telegram : [],
      direction: req.body.direction,
      note: req.body.note,
      enabled: req.body.enabled !== false,
      createdBy: actorOf(req),
    });
    await writeAudit({
      user: actorOf(req),
      action: "telegram.links.save",
      category: "settings",
      result: errors.length > 0 ? "partial" : "success",
      details: { created: links.length, failed: errors.length },
    });
    return sendSuccess(res, { links, errors });
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

export async function saveLink(req, res) {
  try {
    const link = await upsertLink({
      waJid: req.body.waJid,
      waLabel: req.body.waLabel,
      telegramChatId: req.body.telegramChatId,
      telegramLabel: req.body.telegramLabel,
      direction: req.body.direction,
      note: req.body.note,
      enabled: req.body.enabled !== false,
      createdBy: actorOf(req),
    });
    await writeAudit({
      user: actorOf(req),
      action: "telegram.link",
      category: "settings",
      details: {
        waJid: link.waJid,
        telegramChatId: link.telegramChatId,
        direction: link.direction,
      },
    });
    return sendSuccess(res, { link }, "Link saved");
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * PATCH /api/telegram/links/:id
 */
export async function patchLink(req, res) {
  try {
    const link = await updateLink(req.params.id, {
      direction: req.body.direction,
      enabled: req.body.enabled,
      note: req.body.note,
    });
    if (!link) return sendError(res, "Link not found or no changes", 404);
    return sendSuccess(res, { link }, "Link updated");
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * DELETE /api/telegram/links/:id
 */
export async function removeLink(req, res) {
  try {
    const removed = await deleteLink(req.params.id);
    if (!removed) return sendError(res, "Link not found", 404);
    return sendSuccess(res, null, "Link removed");
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/telegram/preview — render a draft for both platforms
 *
 * Lets the compose form show exactly what each platform will receive, since
 * the two disagree on markdown syntax and only Telegram requires escaping.
 */
export function previewMessage(req, res) {
  try {
    return sendSuccess(res, renderPreview(req.body.text || ""));
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * POST /api/telegram/send — send or schedule a Telegram message
 */
export async function sendMessage(req, res) {
  const uploaded = req.file?.path ? [req.file.path] : [];
  let claimed = false;
  try {
    const account = await getTelegramAccount();
    if (!account?.isActive) {
      return sendError(res, "Telegram is not connected", 400);
    }

    const { chatId, type = "text", text, caption, scheduleAt } = req.body;
    if (!chatId) return sendValidationError(res, ["A chat is required"]);

    const message = await addTelegramMessage({
      chatId,
      type,
      text,
      caption,
      mediaPath: req.file?.path || null,
      scheduleAt: scheduleAt || null,
      source: "dashboard",
    });
    claimed = true;

    // Mirroring happens in the worker now (workers/telegramProcessor.js), on
    // delivery, so it fires for every Telegram send rather than only the ones
    // composed on this page. Reported as pending here because the job has been
    // queued, not yet sent.
    const mirrored = (await whatsappTargetsFor(chatId)).length;

    return sendSuccess(
      res,
      { message, mirroredToWhatsApp: mirrored },
      mirrored > 0
        ? `Message queued, and mirrored to ${mirrored} linked WhatsApp target(s)`
        : scheduleAt
          ? "Message scheduled"
          : "Message queued",
    );
  } catch (err) {
    logger.error({ err }, "Telegram send failed");
    return sendError(res, err.message, 500);
  } finally {
    if (!claimed) cleanupFiles(uploaded);
  }
}

/**
 * GET /api/telegram/messages
 */
export async function getMessages(req, res) {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const [{ messages, total }, stats] = await Promise.all([
      listTelegramMessages({
        status: req.query.status,
        chatId: req.query.chatId,
        limit,
        offset,
      }),
      getTelegramStats(),
    ]);
    return sendSuccess(res, { messages, total, limit, offset, stats });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/telegram/messages/:jobId/cancel
 */
export async function cancelMessage(req, res) {
  try {
    await cancelTelegramMessage(req.params.jobId);
    return sendSuccess(res, null, "Message cancelled");
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * PATCH /api/telegram/messages/:jobId — rewrite a queued Telegram message.
 *
 * The twin of `handleEditJob`, and multipart for the same reason: a queued
 * message can be retyped, and the new type may carry a file. The `replaceMedia`
 * field is what distinguishes "here are the new attachments" from "I only
 * changed the caption" — multer reports an empty file list either way.
 */
export async function editMessage(req, res) {
  // `.single("media")`, so at most one — Telegram has no album, the only type
  // that takes more than one.
  const uploaded = uploadedFiles(req);
  const media = createMediaClaim(uploaded);
  try {
    const { text, caption, type } = req.body || {};
    const interactive = parseInteractiveField(req.body?.interactive);
    if (interactive === MALFORMED_INTERACTIVE) {
      return sendValidationError(res, [
        "Interactive payload is not valid JSON",
      ]);
    }

    const replacing = isTrue(req.body?.replaceMedia) || uploaded.length > 0;
    const mediaPaths = replacing
      ? uploaded.map((file) => file.path)
      : undefined;

    if (
      text === undefined &&
      caption === undefined &&
      !interactive &&
      !type &&
      mediaPaths === undefined
    ) {
      return sendValidationError(res, ["New content is required"]);
    }
    // Checked by type before the service sees them, so a non-string arrives as
    // a sentence the operator can act on rather than as a Mongoose CastError.
    for (const [name, value] of [
      ["Text", text],
      ["Caption", caption],
      ["Type", type],
    ]) {
      if (value !== undefined && typeof value !== "string") {
        return sendValidationError(res, [`${name} must be a string`]);
      }
    }

    const result = await editTelegramMessage(req.params.jobId, {
      text,
      caption,
      interactive,
      type,
      mediaPaths,
    });
    media.claim();
    // The file this edit replaced, deleted after the record is written — the
    // queue reads the record, so a delete that ran first would leave a job
    // pointing at a file that is gone if the write then failed.
    if (mediaPaths !== undefined) {
      cleanupFiles(replacedUploads(result.previous?.mediaPath));
    }
    return sendSuccess(res, { mode: result.mode }, "Message updated");
  } catch (err) {
    // Logged before answering, like the WhatsApp twin. A Redis outage or a
    // failed write during an edit is reported to the operator as a bare 400
    // with a redacted message — the class of failure that most needs a server
    // trace is otherwise the one that leaves none.
    logger.error({ err }, "Edit Telegram message error");
    return sendError(res, err.message, 400);
  } finally {
    // Anything the edit did not take is deleted, which is every refusal above:
    // the bytes were on disk before the first rule ran.
    media.release();
  }
}

/**
 * POST /api/telegram/messages/:jobId/reschedule
 */
export async function rescheduleMessage(req, res) {
  try {
    if (!req.body.scheduleAt) {
      return sendValidationError(res, ["A schedule time is required"]);
    }
    const message = await rescheduleTelegramMessage(
      req.params.jobId,
      req.body.scheduleAt,
    );
    return sendSuccess(res, { message }, "Message rescheduled");
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

// ============================================================
// Personal account (MTProto) — a real Telegram user, not the bot above.
// Every step is a durable worker command: the live connection belongs to
// the worker process, the same boundary WhatsApp draws around Baileys.
// ============================================================

/**
 * GET /api/telegram/user-session/status
 */
export async function getUserSessionStatus(_req, res) {
  try {
    const status = await runWorkerCommand(COMMANDS.TELEGRAM_USER_STATUS);
    return sendSuccess(res, status);
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/telegram/user-session/login/start — send a login code
 */
export async function startUserLogin(req, res) {
  try {
    const phoneNumber = String(req.body.phoneNumber || "").trim();
    if (!phoneNumber) {
      return sendValidationError(res, ["A phone number is required"]);
    }
    const result = await runWorkerCommand(
      COMMANDS.TELEGRAM_USER_START_LOGIN,
      { phoneNumber },
      30_000,
    );
    return sendSuccess(res, result, `Code sent to ${phoneNumber}`);
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * POST /api/telegram/user-session/login/code — submit the code Telegram sent
 */
export async function submitUserLoginCode(req, res) {
  try {
    const code = String(req.body.code || "").trim();
    if (!code) return sendValidationError(res, ["The login code is required"]);

    const result = await runWorkerCommand(
      COMMANDS.TELEGRAM_USER_SUBMIT_CODE,
      { code },
      30_000,
    );
    if (result.needsPassword) {
      return sendSuccess(res, result, "Two-factor password required");
    }
    await writeAudit({
      user: actorOf(req),
      action: "telegram.user_session.connect",
      category: "settings",
      details: { username: result.username, phoneNumber: result.phoneNumber },
    });
    return sendSuccess(res, result, "Telegram account connected");
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * POST /api/telegram/user-session/login/password — submit the 2FA password
 */
export async function submitUserLoginPassword(req, res) {
  try {
    const password = String(req.body.password || "");
    if (!password)
      return sendValidationError(res, ["The password is required"]);

    const result = await runWorkerCommand(
      COMMANDS.TELEGRAM_USER_SUBMIT_2FA,
      { encryptedPassword: encryptSecret(password, TELEGRAM_2FA_PURPOSE) },
      30_000,
    );
    await writeAudit({
      user: actorOf(req),
      action: "telegram.user_session.connect",
      category: "settings",
      details: { username: result.username, phoneNumber: result.phoneNumber },
    });
    return sendSuccess(res, result, "Telegram account connected");
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * POST /api/telegram/user-session/logout
 */
export async function logoutUserSession(req, res) {
  try {
    await runWorkerCommand(COMMANDS.TELEGRAM_USER_LOGOUT);
    await writeAudit({
      user: actorOf(req),
      action: "telegram.user_session.logout",
      category: "settings",
    });
    return sendSuccess(res, null, "Telegram account disconnected");
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/telegram/user-session/sync — refresh the dialog list
 */
export async function syncUserChats(_req, res) {
  try {
    const result = await runWorkerCommand(
      COMMANDS.TELEGRAM_USER_SYNC_DIALOGS,
      null,
      45_000,
    );
    return sendSuccess(res, result, `Synced ${result.count} chats`);
  } catch (err) {
    return sendError(res, err.message, 400);
  }
}

/**
 * GET /api/telegram/user-session/chats
 *
 * A plain read of the last synced dialog list — no need to round-trip to the
 * worker for this the way the sync above does.
 */
export async function getUserChats(_req, res) {
  try {
    const docs = await TelegramUserChat.find({}, TELEGRAM_USER_CHAT_PROJECTION)
      .sort({ title: 1 })
      .lean();
    return sendSuccess(res, { chats: toTelegramUserChatDtoList(docs) });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/telegram/user-session/send — send as the connected user
 */
export async function sendUserMessage(req, res) {
  const uploaded = req.file?.path ? [req.file.path] : [];
  try {
    const chatId = String(req.body.chatId || "").trim();
    if (!chatId) return sendValidationError(res, ["A chat is required"]);
    if (!req.body.text && !req.file) {
      return sendValidationError(res, ["A message or media file is required"]);
    }

    const result = await runWorkerCommand(
      COMMANDS.TELEGRAM_USER_SEND,
      { chatId, text: req.body.text || "", mediaPath: req.file?.path || null },
      60_000,
    );
    return sendSuccess(res, result, "Message sent");
  } catch (err) {
    return sendError(res, err.message, 400);
  } finally {
    cleanupFiles(uploaded);
  }
}
