/**
 * Dashboard Controller
 *
 * Handles dashboard-related HTTP requests
 */

import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import {
  LABEL_PROJECTION,
  toLabelDtoList,
  toRecipientProfileDto,
  toUserDto,
} from "../dto/index.js";
import { COMMANDS } from "../events/channels.js";
import { UNSUPPORTED_TYPES_BY_CHAT_KIND, waChatKind } from "../lib/chatKind.js";
import { config } from "../lib/config.js";
import { hoursBetween } from "../lib/dates.js";
import { cleanupFiles } from "../lib/fileCleanup.js";
import {
  INTERACTIVE_TYPES,
  interactivePreviewText,
  normalizeInteractivePayload,
} from "../lib/interactiveMessage.js";
import { normalizeJid } from "../lib/jid.js";
import { createLogger } from "../lib/logger.js";
import {
  hasMessageVariables,
  renderForRecipient,
} from "../lib/messageVariables.js";
import { normalizeProxyUrl, proxyUrlError } from "../lib/proxyUrl.js";
import {
  sendError,
  sendSuccess,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { checkTelegramInteractive } from "../lib/telegramInteractive.js";
import { mimeTypeFilter } from "../lib/uploadErrors.js";
import { updateSettings } from "../models/Settings.js";
import { getTelegramUserSession } from "../models/TelegramUserSession.js";
import { runWorkerCommand } from "../queues/commandQueue.js";
import apiTokens from "../services/apiTokens.js";
import {
  describeWaProxy,
  encryptProxyUrl,
  testProxyConnection,
} from "../services/connectionProxy.js";
import * as contactsService from "../services/contacts.js";
import * as logsService from "../services/logs.js";
import {
  editJobMessage,
  revokeJobMessage,
} from "../services/messageRevisions.js";
import {
  addJob,
  cancelJob,
  deleteJob,
  getJobRecord,
  getUnifiedJobs,
  getUnifiedQueueStats,
  markStatusDeleted,
} from "../services/queue.js";
import { getRecipientProfile } from "../services/recipientProfile.js";
import {
  countRecipients,
  RECIPIENT_KINDS,
  searchRecipients,
} from "../services/recipientSearch.js";
import {
  getScheduledCountByDate,
  getUpcomingScheduled,
  rescheduleMessage,
} from "../services/scheduler.js";
import { getConnectionState } from "../services/sessionState.js";
import { getActiveToken as getActiveTelegramToken } from "../services/telegramApi.js";
import { addTelegramMessage } from "../services/telegramMessages.js";
import * as templatesService from "../services/templates.js";
import * as validationService from "../services/validation.js";

const logger = createLogger("dashboard-controller");

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const uploadDir = config.uploadsDir;
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true, mode: 0o700 });
    }
    cb(null, uploadDir);
  },
  filename: (_req, file, cb) => {
    const uniqueName = `${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  },
});

export const upload = multer({
  storage,
  limits: {
    fileSize: config.upload.maxFileSize,
  },
  // The route wraps this in `handleUploadErrors`, which is what turns a
  // rejection into a 400 naming the type instead of an unhandled 500.
  fileFilter: mimeTypeFilter(),
});

/**
 * GET / - Dashboard home
 */
export async function showDashboard(req, res) {
  const state = getConnectionState();
  // Independent reads — issued together rather than one after the other.
  const [stats, upcoming] = await Promise.all([
    // The unified counts, so the home page includes Telegram sends and
    // campaigns rather than only the WhatsApp queue.
    getUnifiedQueueStats(),
    getUpcomingScheduled(5),
  ]);

  res.json({
    success: true,
    data: {
      user: toUserDto(req.user),
      connectionState: state,
      stats,
      upcoming,
    },
  });
}

/**
 * GET /session - Session management page
 */
export function showSession(req, res) {
  const state = getConnectionState();

  res.json({
    success: true,
    data: { user: toUserDto(req.user), connectionState: state },
  });
}

/**
 * GET /compose - Compose message page
 */
export async function showCompose(req, res) {
  // Every read here is independent; running them together turns seven
  // sequential round trips into one.
  //
  // The four directories are **first pages**, not the directories. This
  // endpoint used to return every contact, every sendable group, every channel
  // and every Telegram chat the account had, on every visit to the compose
  // page, so that the browser could filter them as the operator typed. That is
  // a query, a sort, a JSON body and a React list all growing with how
  // successful the account is, and all thrown away as soon as one row is
  // picked. The picker asks `/compose/recipients` for the rest — see
  // services/recipientSearch.js — and the counts below are what tells it (and
  // the operator) that there are more.
  const [
    contacts,
    groups,
    channels,
    telegramChats,
    telegramUserChats,
    counts,
    localContacts,
    contactGroups,
    templates,
    labels,
    telegramToken,
    telegramUserSession,
  ] = await Promise.all([
    searchRecipients({ kind: "contact" }),
    searchRecipients({ kind: "group" }),
    searchRecipients({ kind: "channel" }),
    searchRecipients({ kind: "telegram_chat" }).catch(() => ({ options: [] })),
    // The personal account is a second, independent Telegram identity: its
    // dialog list is a different collection from the bot's directory, and a
    // chat id from one is meaningless to the other.
    searchRecipients({ kind: "telegram_user_chat" }).catch(() => ({
      options: [],
    })),
    countRecipients().catch(() => ({})),
    contactsService.getContacts({ limit: 100 }),
    contactsService.getGroups(),
    templatesService.getAllTemplates(),
    loadLabels(),
    getActiveTelegramToken(),
    getTelegramUserSession().catch(() => null),
  ]);

  const state = getConnectionState();

  res.json({
    success: true,
    data: {
      user: toUserDto(req.user),
      // Slim picker options — `{value, label, meta}` — rather than the full
      // directory documents. A picker renders three fields; it was being sent
      // twelve.
      contacts: contacts.options,
      groups: groups.options,
      channels: channels.options,
      telegramChats: telegramChats.options,
      telegramUserChats: telegramUserChats.options,
      recipientCounts: counts,
      localContacts: localContacts.contacts,
      localContactsTotal: localContacts.total,
      contactGroups,
      templates,
      labels,
      connectionState: state,
      telegramConnected: Boolean(telegramToken),
      telegramPersonalConnected: Boolean(telegramUserSession?.isActive),
    },
  });
}

/**
 * GET /compose/recipients — one page of one directory, searched server-side.
 *
 * The picker's data source. Bounded by construction: an unknown kind is a 400
 * rather than a silent empty list, and the page size is capped in the service.
 */
export async function searchComposeRecipients(req, res) {
  try {
    const { kind, q, cursor, limit, subKind } = req.query;
    if (!RECIPIENT_KINDS.includes(kind)) {
      return sendValidationError(res, [
        `'kind' must be one of: ${RECIPIENT_KINDS.join(", ")}`,
      ]);
    }
    const page = await searchRecipients({
      kind,
      query: q,
      cursor,
      limit,
      subKind,
    });
    return sendSuccess(res, page);
  } catch (error) {
    logger.error({ err: error }, "Recipient search failed");
    return sendError(res, "Could not search recipients", 500);
  }
}

/**
 * Labels for the compose dropdown. A MongoDB hiccup here should empty the
 * dropdown, not fail the whole page.
 *
 * @returns {Promise<object[]>}
 */
async function loadLabels() {
  try {
    const { Label } = await import("../models/Label.js");
    const labels = await Label.find({}, LABEL_PROJECTION)
      .sort({ name: 1 })
      .lean();
    return toLabelDtoList(labels);
  } catch {
    return [];
  }
}

/**
 * POST /compose - Send/schedule message
 */
export async function handleCompose(req, res) {
  const uploadedPaths = (req.files || []).map((file) => file.path);
  // Media the message will actually send: freshly uploaded files plus copies
  // of any gallery items the user picked. Filled in below.
  const mediaPaths = [...uploadedPaths];
  const claimedPaths = new Set();
  const cleanupUnclaimedUploads = () => {
    cleanupFiles(mediaPaths.filter((filePath) => !claimedPaths.has(filePath)));
  };

  try {
    const {
      targetType,
      target,
      messageType,
      scheduleAt,
      recurrence,
      ptt,
      delayMinSeconds = 3,
      delayMaxSeconds = 8,
      bypassWorkingHours = false,
      saveToGallery = false,
      galleryItemIds,
      interactive,
      sendPlatforms = "whatsapp",
      telegramChatId,
      telegramIdentity = "bot",
    } = req.body;
    // Rebound below once the recipient is known, so `{{name}}` is answered
    // before either destination sees the message.
    let { text, caption } = req.body;

    // Telegram is an independent destination picked directly in Compose (its
    // own chat picker), not derived from the WhatsApp target or any
    // ChannelLink mirror — so it applies regardless of which WhatsApp target
    // path (single target, label campaign, local-group campaign) is taken
    // below, and "telegram only" skips WhatsApp entirely.
    const wantsTelegram =
      sendPlatforms === "both" || sendPlatforms === "telegram";
    const wantsWhatsApp = sendPlatforms !== "telegram";
    // Which Telegram identity sends: the bot (Bot API) or the connected
    // personal account (MTProto). They reach different chats, so the choice
    // has to travel with the job all the way to the worker.
    const identity = telegramIdentity === "personal" ? "personal" : "bot";

    // "Save to gallery" runs before anything is queued, because the queue
    // deletes a message's media once it has been delivered.
    if (saveToGallery === "true" || saveToGallery === true) {
      await saveUploadsToGallery(req);
    }

    // Gallery picks are copied into uploads/ rather than sent from their
    // original path, so the post-send cleanup removes the copy and leaves the
    // saved original in place.
    // Which copy came from which gallery item. The copies are deleted once the
    // message is delivered, so this map is what lets a delivered job still
    // point at the original the operator can look at.
    const galleryItemByPath = new Map();
    const galleryIds = parseGalleryIds(galleryItemIds);
    if (galleryIds.length > 0) {
      const { materializeForSendDetailed } = await import(
        "../services/gallery.js"
      );
      const copies = await materializeForSendDetailed(galleryIds);
      for (const copy of copies) {
        galleryItemByPath.set(copy.path, copy.galleryItemId);
        mediaPaths.push(copy.path);
      }
    }

    /** @param {string[]} paths @returns {string[]} the gallery ids among them */
    const galleryIdsFor = (paths) =>
      paths.map((file) => galleryItemByPath.get(file)).filter(Boolean);

    if (wantsTelegram && !telegramChatId) {
      cleanupUnclaimedUploads();
      return sendValidationError(res, ["Select a Telegram chat"]);
    }
    if (wantsTelegram && identity === "personal" && messageType === "audio") {
      cleanupUnclaimedUploads();
      return sendValidationError(res, [
        "Voice notes are not supported from the Telegram personal account — send them from the bot",
      ]);
    }
    // Telegram sends polls and keyboards through the Bot API, which the
    // personal account (MTProto) has no equivalent for.
    if (
      wantsTelegram &&
      identity === "personal" &&
      INTERACTIVE_TYPES.includes(messageType)
    ) {
      cleanupUnclaimedUploads();
      return sendValidationError(res, [
        "Polls and interactive buttons can only be sent from the Telegram bot — switch the identity, or send to WhatsApp only",
      ]);
    }
    if (wantsTelegram && messageType === "album") {
      cleanupUnclaimedUploads();
      return sendValidationError(res, [
        "Albums are not supported for Telegram yet — send to WhatsApp only, or send the images as separate messages",
      ]);
    }
    if (wantsTelegram && recurrence) {
      cleanupUnclaimedUploads();
      return sendValidationError(res, [
        "Recurring schedules are not supported for Telegram sends",
      ]);
    }

    // Parsed once, before either destination branch: both the WhatsApp queue
    // and the Telegram queue store the same canonical payload, and validating
    // it twice in two places is how the two drift.
    let interactivePayload = null;
    if (INTERACTIVE_TYPES.includes(messageType)) {
      try {
        interactivePayload = normalizeInteractivePayload(
          messageType,
          typeof interactive === "string"
            ? JSON.parse(interactive)
            : interactive,
        );
      } catch (error) {
        cleanupUnclaimedUploads();
        return sendValidationError(res, [error.message]);
      }
      // Telegram's own limits differ from WhatsApp's — a 13-option poll is
      // fine on one and rejected by the other — so the destination's rules are
      // checked before anything is queued rather than at send time.
      if (wantsTelegram) {
        const verdict = checkTelegramInteractive(
          messageType,
          interactivePayload,
        );
        if (!verdict.ok) {
          cleanupUnclaimedUploads();
          return sendValidationError(res, [verdict.reason]);
        }
      }
    }

    // Telegram-only: none of the WhatsApp target/campaign logic below applies.
    if (!wantsWhatsApp) {
      const supportedTelegramTypes = new Set([
        "text",
        "image",
        "video",
        "audio",
        "document",
        ...INTERACTIVE_TYPES,
      ]);
      if (!supportedTelegramTypes.has(messageType)) {
        cleanupUnclaimedUploads();
        return sendValidationError(res, ["Invalid message type"]);
      }
      if (!INTERACTIVE_TYPES.includes(messageType)) {
        if (messageType === "text" && !text) {
          cleanupUnclaimedUploads();
          return sendValidationError(res, [
            "Text is required for text messages",
          ]);
        }
        if (messageType !== "text" && mediaPaths.length === 0) {
          cleanupUnclaimedUploads();
          return sendValidationError(res, ["Media file is required"]);
        }
      }

      try {
        const messages = await sendTelegramForCompose({
          chatId: telegramChatId,
          identity,
          messageType,
          text,
          caption,
          mediaPaths,
          galleryItemByPath,
          interactive: interactivePayload,
          scheduleAt: scheduleAt || null,
        });
        for (const filePath of mediaPaths) claimedPaths.add(filePath);
        logger.info(
          `Dashboard: ${messages.length} Telegram job(s) created by ${req.user.username}`,
        );
        return sendSuccess(
          res,
          {
            type: "telegram",
            telegramChatId,
            telegramIdentity: identity,
            count: messages.length,
          },
          scheduleAt
            ? "Message scheduled successfully"
            : "Message queued for sending",
        );
      } catch (error) {
        cleanupUnclaimedUploads();
        logger.error({ err: error }, "Telegram compose error");
        return sendError(res, error, 500);
      }
    }

    if (
      recurrence &&
      (targetType === "label" ||
        (targetType === "contact_group" &&
          String(target || "").startsWith("lg_")))
    ) {
      cleanupUnclaimedUploads();
      return sendValidationError(res, [
        "Recurring campaigns are not supported yet. Use a single recipient, WhatsApp group, channel, or status target.",
      ]);
    }

    // ============================================================
    // AUTO-CAMPAIGN: label + local_group → always create a campaign
    // (ban risk mitigation + progress tracking + random delays)
    // ============================================================
    if (targetType === "label") {
      const { createCampaignFromLabel } = await import(
        "../services/campaign.js"
      );
      const campaign = await createCampaignFromLabel(
        target,
        {
          messageType,
          text,
          caption,
          mediaPaths,
          ptt: ptt === "true" || ptt === true,
          delayMinSeconds: parseInt(delayMinSeconds, 10),
          delayMaxSeconds: parseInt(delayMaxSeconds, 10),
          scheduledStartTime: scheduleAt || null,
        },
        { bypassWorkingHours: bypassWorkingHours === "true" },
      );
      for (const filePath of mediaPaths) claimedPaths.add(filePath);
      const telegramWarning = wantsTelegram
        ? await sendTelegramSideEffect({
            chatId: telegramChatId,
            identity,
            messageType,
            text,
            caption,
            mediaPaths,
            galleryItemByPath,
            scheduleAt: scheduleAt || null,
          })
        : null;
      return sendSuccess(
        res,
        {
          type: "campaign",
          campaignId: campaign._id.toString(),
          totalRecipients: campaign.totalRecipients,
          redirectTo: `/campaign/${campaign._id}`,
          telegramWarning,
        },
        `Campaign created for ${campaign.totalRecipients} label recipients`,
      );
    }

    // local_group → also auto-campaign
    if (
      targetType === "contact_group" &&
      String(target || "").startsWith("lg_")
    ) {
      const { createCampaignFromLocalGroup } = await import(
        "../services/campaign.js"
      );
      const groupId = parseInt(target.replace("lg_", ""), 10);
      const members = await contactsService.getGroupContactPhones(groupId);
      if (members.length === 0) {
        cleanupUnclaimedUploads();
        return sendError(res, "Selected group has no members", 400);
      }
      const campaign = await createCampaignFromLocalGroup(
        groupId,
        members,
        {
          messageType,
          text,
          caption,
          mediaPaths,
          ptt: ptt === "true" || ptt === true,
          delayMinSeconds: parseInt(delayMinSeconds, 10),
          delayMaxSeconds: parseInt(delayMaxSeconds, 10),
          scheduledStartTime: scheduleAt || null,
        },
        { bypassWorkingHours: bypassWorkingHours === "true" },
      );
      for (const filePath of mediaPaths) claimedPaths.add(filePath);
      const telegramWarning = wantsTelegram
        ? await sendTelegramSideEffect({
            chatId: telegramChatId,
            identity,
            messageType,
            text,
            caption,
            mediaPaths,
            galleryItemByPath,
            scheduleAt: scheduleAt || null,
          })
        : null;
      return sendSuccess(
        res,
        {
          type: "campaign",
          campaignId: campaign._id.toString(),
          totalRecipients: campaign.totalRecipients,
          redirectTo: `/campaign/${campaign._id}`,
          telegramWarning,
        },
        `Campaign created for ${members.length} group members`,
      );
    }

    // ============================================================
    // SINGLE TARGET: contact, group, channel, custom, status, jid
    // ============================================================
    let jid;
    if (targetType === "custom") {
      const cleaned = target.replace(/[^\d]/g, "");
      const validation = await runWorkerCommand(COMMANDS.CHECK_JID, {
        jid: cleaned,
      });
      if (!validation.exists) {
        cleanupUnclaimedUploads();
        return sendError(res, "The number is not registered on WhatsApp.", 400);
      }
      jid = target;
    } else if (targetType === "jid") {
      jid = target;
    } else if (targetType === "status") {
      jid = "status@broadcast";
    } else {
      jid = target;
    }

    const normalizedJid = normalizeJid(jid);
    if (!normalizedJid) {
      cleanupUnclaimedUploads();
      return sendError(res, "Invalid target", 400);
    }

    // `{{name}}` and friends are answered here, where the recipient is known,
    // rather than being delivered as literal braces. Resolved once and reused
    // by both destinations so WhatsApp and Telegram receive the same words.
    if (hasMessageVariables(text, caption)) {
      const { getRecipientNameMap, recipientPhone } = await import(
        "../services/recipientDirectory.js"
      );
      const names = await getRecipientNameMap([normalizedJid]);
      const rendered = renderForRecipient(
        { text, caption },
        {
          name: names.get(normalizedJid) ?? null,
          phone: recipientPhone(normalizedJid),
          jid: normalizedJid,
        },
      );
      text = rendered.text;
      caption = rendered.caption;
    }

    const supportedTypes = new Set([
      "text",
      "image",
      "video",
      "audio",
      "document",
      "album",
      ...INTERACTIVE_TYPES,
    ]);
    if (!supportedTypes.has(messageType)) {
      cleanupUnclaimedUploads();
      return sendValidationError(res, ["Invalid message type"]);
    }

    // WhatsApp itself refuses a document in a channel and refuses a document or
    // an album as a status update. The compose form already hides those
    // combinations; this repeats the rule server-side because a template, the
    // v1 API or a stale tab can all arrive with one anyway, and WhatsApp's own
    // refusal surfaces as an opaque failure several minutes later in the queue.
    const unsupportedForTarget =
      UNSUPPORTED_TYPES_BY_CHAT_KIND[waChatKind(normalizedJid)] ?? [];
    if (unsupportedForTarget.includes(messageType)) {
      cleanupUnclaimedUploads();
      return sendValidationError(res, [
        `WhatsApp does not accept a ${messageType} message for this kind of chat`,
      ]);
    }

    // Poll, buttons and list menu. Validated here rather than in the worker so
    // a malformed payload is rejected while the operator is still looking at
    // the form — for a scheduled send the worker would not notice for days.
    if (INTERACTIVE_TYPES.includes(messageType)) {
      cleanupUnclaimedUploads();
      const payload = interactivePayload;

      const job = await addJob({
        jid: normalizedJid,
        type: messageType,
        interactive: payload,
        // The plain-text rendering is what the queue list shows, and what a
        // recipient whose client strips the controls ends up reading.
        text: interactivePreviewText(messageType, payload),
        scheduleAt: scheduleAt || null,
        recurrence: recurrence || null,
        source: "dashboard",
      });
      // A "both" send has to fan out here too. This branch returns early, so
      // without it the Telegram half was dropped while the response still said
      // the message was queued.
      const telegramWarning = wantsTelegram
        ? await sendTelegramSideEffect({
            chatId: telegramChatId,
            identity,
            messageType,
            interactive: payload,
            scheduleAt: scheduleAt || null,
          })
        : null;

      return sendSuccess(
        res,
        { type: messageType, jid: normalizedJid, job, telegramWarning },
        scheduleAt ? "Message scheduled" : "Message queued",
      );
    }
    if (messageType === "text" && mediaPaths.length > 0) {
      cleanupUnclaimedUploads();
      return sendValidationError(res, [
        "Remove media files before sending a text message",
      ]);
    }

    // Album type — single BullMQ job
    if (messageType === "album") {
      if (mediaPaths.length < 2) {
        cleanupUnclaimedUploads();
        return sendValidationError(res, [
          "At least two images or videos are required for an album",
        ]);
      }
      const job = await addJob({
        jid: normalizedJid,
        type: "album",
        mediaPaths,
        galleryItemIds: galleryIdsFor(mediaPaths),
        caption: caption || "",
        scheduleAt: scheduleAt || null,
        recurrence: recurrence || null,
        source: "dashboard",
      });
      for (const filePath of mediaPaths) claimedPaths.add(filePath);
      return sendSuccess(
        res,
        { type: "album", jid: normalizedJid, job },
        `Album (${mediaPaths.length} images) queued`,
      );
    }

    const jobs = [];
    const MULTI_FILE_DELAY_MS = 3000;
    // A text message still needs one pass through the loop, hence the [null].
    const mediaFiles = mediaPaths.length > 0 ? mediaPaths : [null];

    for (let fileIndex = 0; fileIndex < mediaFiles.length; fileIndex++) {
      const mediaPath = mediaFiles[fileIndex];

      if (messageType === "text" && !text) {
        cleanupUnclaimedUploads();
        return sendValidationError(res, ["Text is required for text messages"]);
      }
      if (
        ["image", "video", "audio", "document"].includes(messageType) &&
        !mediaPath
      ) {
        cleanupUnclaimedUploads();
        return sendValidationError(res, ["Media file is required"]);
      }

      let jobScheduleAt = scheduleAt || null;
      if (mediaFiles.length > 1 && fileIndex > 0) {
        const baseTime = scheduleAt ? new Date(scheduleAt) : new Date();
        jobScheduleAt = new Date(
          baseTime.getTime() + fileIndex * MULTI_FILE_DELAY_MS,
        ).toISOString();
      }

      const job = await addJob({
        jid: normalizedJid,
        type: messageType,
        text: messageType === "text" ? text : null,
        mediaPath,
        galleryItemIds: galleryIdsFor(mediaPath ? [mediaPath] : []),
        caption: ["image", "video", "document"].includes(messageType)
          ? caption || text
          : null,
        ptt: ptt === "true" || ptt === true,
        scheduleAt: jobScheduleAt,
        recurrence: recurrence || null,
        source: "dashboard",
      });
      jobs.push(job);
      if (mediaPath) claimedPaths.add(mediaPath);
    }

    if (jobs.length === 0) return sendError(res, "No valid targets found", 400);
    logger.info(
      `Dashboard: ${jobs.length} Job(s) created by ${req.user.username}`,
    );
    const telegramWarning = wantsTelegram
      ? await sendTelegramSideEffect({
          chatId: telegramChatId,
          identity,
          messageType,
          text,
          caption,
          mediaPaths,
          scheduleAt: scheduleAt || null,
        })
      : null;
    return sendSuccess(
      res,
      { job: jobs[0], count: jobs.length, telegramWarning },
      scheduleAt
        ? "Message scheduled successfully"
        : "Message queued for sending",
    );
  } catch (error) {
    if (error.mediaPersisted) {
      for (const filePath of mediaPaths) claimedPaths.add(filePath);
    }
    cleanupUnclaimedUploads();
    logger.error({ err: error }, "Compose error");
    return sendError(res, error, 500);
  }
}

/**
 * Copy an uploaded/gallery file so a "both" send can hand Telegram its own
 * path — the WhatsApp queue deletes its media on delivery, and Telegram's
 * queue does the same, so the two destinations cannot share one file.
 *
 * @param {string} mediaPath
 * @returns {Promise<string>}
 */
async function duplicateForTelegram(mediaPath) {
  const destPath = path.join(
    config.uploadsDir,
    `${uuidv4()}${path.extname(mediaPath)}`,
  );
  await fs.promises.copyFile(mediaPath, destPath);
  return destPath;
}

/**
 * Queue the Telegram side of a compose send. One message for text, or one
 * per media file (mirroring how the WhatsApp loop above sends one job per
 * file), all as canonical markdown rendered at actual send time.
 *
 * @param {object} params
 * @param {string} params.chatId
 * @param {"bot"|"personal"} [params.identity]
 * @param {string} params.messageType
 * @param {string} [params.text]
 * @param {string} [params.caption]
 * @param {string[]} params.mediaPaths already-resolved local file paths
 * @param {string|null} params.scheduleAt
 * @param {boolean} [params.duplicateMedia] copy each file first — required
 *   whenever the same paths are also queued for WhatsApp
 * @returns {Promise<object[]>} the created TelegramMessage DTOs
 */
async function sendTelegramForCompose({
  chatId,
  identity = "bot",
  messageType,
  text,
  caption,
  mediaPaths,
  // path → gallery item id, for the same reason the WhatsApp side carries it.
  galleryItemByPath = new Map(),
  interactive = null,
  scheduleAt,
  duplicateMedia = false,
}) {
  if (INTERACTIVE_TYPES.includes(messageType)) {
    return [
      await addTelegramMessage({
        chatId,
        identity,
        type: messageType,
        // The plain-text rendering rides along as the message body for the
        // keyboard types and as the queue row's label for all three.
        text: interactivePreviewText(messageType, interactive),
        interactive,
        scheduleAt,
        source: "dashboard",
      }),
    ];
  }

  if (messageType === "text") {
    return [
      await addTelegramMessage({
        chatId,
        identity,
        type: "text",
        text,
        scheduleAt,
        source: "dashboard",
      }),
    ];
  }

  const effectiveCaption = ["image", "video", "document"].includes(messageType)
    ? caption || text || null
    : caption || null;

  const messages = [];
  for (const mediaPath of mediaPaths) {
    const path_ = duplicateMedia
      ? await duplicateForTelegram(mediaPath)
      : mediaPath;
    const galleryItemId = galleryItemByPath.get(mediaPath);
    messages.push(
      await addTelegramMessage({
        chatId,
        identity,
        type: messageType,
        caption: effectiveCaption,
        mediaPath: path_,
        galleryItemIds: galleryItemId ? [galleryItemId] : [],
        scheduleAt,
        source: "dashboard",
      }),
    );
  }
  return messages;
}

/**
 * Telegram fan-out for a "both" send: the WhatsApp side has already been
 * queued successfully by the time this runs, so a Telegram failure here is
 * reported back as a warning rather than failing the whole request — the
 * user's WhatsApp message is already committed.
 *
 * @param {object} params same shape as {@link sendTelegramForCompose}, minus `duplicateMedia`
 * @returns {Promise<string|null>} a warning message, or null on success
 */
async function sendTelegramSideEffect(params) {
  try {
    await sendTelegramForCompose({ ...params, duplicateMedia: true });
    return null;
  } catch (error) {
    logger.error({ err: error }, "Telegram compose fan-out failed");
    return `Telegram send failed: ${error.message}`;
  }
}

/**
 * Accepts either a JSON array or a comma-separated list, since the compose
 * form posts multipart rather than JSON.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function parseGalleryIds(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  const raw = String(value).trim();
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(Boolean).map(String) : [];
    } catch {
      return [];
    }
  }
  return raw
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

/**
 * Copy this request's uploads into the gallery. Failures are logged rather
 * than thrown: not being able to keep a copy should not stop the message from
 * being sent.
 *
 * @param {import("express").Request} req
 * @returns {Promise<void>}
 */
async function saveUploadsToGallery(req) {
  if (!req.files?.length) return;
  const { addToGallery } = await import("../services/gallery.js");
  for (const file of req.files) {
    try {
      await addToGallery({
        filePath: file.path,
        originalName: file.originalname,
        mimeType: file.mimetype,
        uploadedBy: req.user?.username || "admin",
      });
    } catch (error) {
      logger.warn(
        { err: error, file: file.originalname },
        "Could not save upload to gallery",
      );
    }
  }
}

/**
 * GET /compose/validate - Validate a phone number or JID
 */
/**
 * GET /compose/recipient-profile — the header data for the preview.
 *
 * Cheap by construction: it answers from the cache and lets the refresh run
 * behind the response, so a preview that re-renders on every keystroke costs
 * one indexed MongoDB read rather than a round trip to WhatsApp or Telegram.
 */
export async function getRecipientPreviewProfile(req, res) {
  try {
    const { platform, target } = req.query;
    if (!target) return sendValidationError(res, ["Target is required"]);

    const profile = await getRecipientProfile({
      platform: String(platform ?? "whatsapp"),
      peerId: String(target),
    });
    return sendSuccess(res, { profile: toRecipientProfileDto(profile) });
  } catch (err) {
    logger.warn({ err }, "getRecipientPreviewProfile error");
    // A header without a photo is a working preview, so this never fails the
    // request — the client falls back to the letter avatar.
    return sendSuccess(res, { profile: null });
  }
}

export async function validateRecipient(req, res) {
  try {
    const { target, type } = req.query;

    if (!target) {
      return sendValidationError(res, ["Target is required"]);
    }

    let isValidFormat = false;
    let formatted = null;
    let reason = null;
    let onWhatsApp = false;

    if (type === "custom") {
      // Validate phone number using google-libphonenumber
      // Clean the input - remove any non-digit characters except +
      const cleaned = target.replace(/[^\d+]/g, "");
      const result = validationService.parsePhoneNumber(cleaned);

      isValidFormat = result.valid;
      if (result.valid) {
        // Format to E.164 without +
        formatted = result.e164.replace("+", "");

        // Check if on WhatsApp
        try {
          const validation = await runWorkerCommand(COMMANDS.CHECK_JID, {
            jid: formatted,
          });
          onWhatsApp = validation.exists;
        } catch (err) {
          logger.warn({ err }, "Failed to check WhatsApp status");
          // If WhatsApp check fails, just return format validation
        }
      } else {
        reason = result.reason || "Invalid phone number format";
      }
    } else if (type === "jid") {
      // Validate JID format
      // Valid formats: number@s.whatsapp.net, groupid@g.us, id@newsletter, id@lid, etc.
      const jidPattern = /^[\w\d.-]+@[\w\d.-]+$/;
      isValidFormat = jidPattern.test(target);

      if (isValidFormat) {
        formatted = target;

        // Check if on WhatsApp (only for s.whatsapp.net JIDs)
        if (target.endsWith("@s.whatsapp.net")) {
          try {
            const validation = await runWorkerCommand(COMMANDS.CHECK_JID, {
              jid: target,
            });
            onWhatsApp = validation.exists;
          } catch (err) {
            logger.warn({ err }, "Failed to check WhatsApp status");
          }
        } else {
          // For groups, channels, etc., assume valid
          onWhatsApp = true;
        }
      } else {
        reason = "Invalid JID format. Must be in format: id@domain";
      }
    } else {
      return sendValidationError(res, ["Invalid validation type"]);
    }

    return sendSuccess(res, {
      isValidFormat,
      isOnWhatsApp: onWhatsApp,
      formatted,
      reason,
      original: target,
    });
  } catch (error) {
    logger.error({ err: error }, "Validation error");
    return sendError(res, error, 500);
  }
}

/**
 * GET /queue - Message queue page
 */
export async function showQueue(req, res) {
  const { status, platform } = req.query;
  const currentPage = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const pageSize = Math.min(
    Math.max(parseInt(req.query.limit, 10) || 20, 1),
    200,
  );
  const offset = (currentPage - 1) * pageSize;

  const [{ jobs, total }, stats] = await Promise.all([
    getUnifiedJobs({
      status: status || null,
      platform: platform || "all",
      limit: pageSize,
      offset,
    }),
    getUnifiedQueueStats(),
  ]);

  res.json({
    success: true,
    data: {
      jobs,
      stats,
      total,
      pageSize,
      pages: Math.max(Math.ceil(total / pageSize), 1),
      currentPage,
      currentStatus: status || "all",
      currentPlatform: platform || "all",
    },
  });
}

/**
 * POST /queue/:jobId/cancel - Cancel a job
 */
export async function handleCancelJob(req, res) {
  try {
    await cancelJob(req.params.jobId);
    return sendSuccess(res, null, "Job cancelled successfully");
  } catch (error) {
    logger.error({ err: error }, "Cancel job error");
    return sendError(res, error, 400);
  }
}

/**
 * DELETE /queue/:jobId - Delete a job
 */
export async function handleDeleteJob(req, res) {
  try {
    const deleted = await deleteJob(req.params.jobId);

    if (!deleted) {
      return sendError(res, "Job not found", 404);
    }

    return sendSuccess(res, null, "Job deleted successfully");
  } catch (error) {
    logger.error({ err: error }, "Delete job error");
    return sendError(res, error, 500);
  }
}

/**
 * POST /queue/:jobId/reschedule - Reschedule a job
 */
export async function handleRescheduleJob(req, res) {
  try {
    const { scheduleAt } = req.body;

    if (!scheduleAt) {
      return sendValidationError(res, ["Schedule time is required"]);
    }

    const job = await rescheduleMessage(req.params.jobId, scheduleAt);
    return sendSuccess(res, { job }, "Job rescheduled successfully");
  } catch (error) {
    logger.error({ err: error }, "Reschedule job error");
    return sendError(res, error, 400);
  }
}

/**
 * PATCH /queue/:jobId - Rewrite a message.
 *
 * One endpoint covers both cases deliberately: from the operator's side "change
 * what this says" is one intent, and whether that means rewriting a queued
 * record or editing a delivered message is a detail of how far the message got.
 * The response says which happened so the UI can word its toast honestly.
 */
export async function handleEditJob(req, res) {
  try {
    const { text, caption, interactive } = req.body || {};
    if (text === undefined && caption === undefined && !interactive) {
      return sendValidationError(res, ["New content is required"]);
    }
    if (text !== undefined && typeof text !== "string") {
      return sendValidationError(res, ["Text must be a string"]);
    }
    if (caption !== undefined && typeof caption !== "string") {
      return sendValidationError(res, ["Caption must be a string"]);
    }

    const result = await editJobMessage(req.params.jobId, {
      text,
      caption,
      interactive,
    });
    return sendSuccess(
      res,
      { mode: result.mode },
      result.mode === "queued"
        ? "Message updated before sending"
        : "Message edited on WhatsApp",
    );
  } catch (error) {
    logger.error({ err: error }, "Edit job error");
    return sendError(res, error.message || error, 400);
  }
}

/**
 * DELETE /queue/:jobId/message - Recall a delivered message for everyone
 */
export async function handleRevokeJob(req, res) {
  try {
    await revokeJobMessage(req.params.jobId);
    return sendSuccess(res, null, "Message deleted for everyone");
  } catch (error) {
    logger.error({ err: error }, "Revoke job error");
    return sendError(res, error.message || error, 400);
  }
}

/**
 * DELETE /queue/:jobId/status - Delete a status message from WhatsApp
 */
export async function handleDeleteStatus(req, res) {
  try {
    // The raw record is needed here: the DTO deliberately reduces `messageKey`
    // to a boolean, and this handler needs the key itself.
    const job = await getJobRecord(req.params.jobId);

    if (!job) {
      return sendError(res, "Job not found", 404);
    }

    // Check if this is a status message
    if (job.jid !== "status@broadcast") {
      return sendError(res, "This is not a status message", 400);
    }

    // Check if message key exists
    if (!job.messageKey) {
      return sendError(
        res,
        "Message key not available. Cannot delete status.",
        400,
      );
    }

    // WhatsApp only allows a status to be revoked within 24 hours.
    const hoursDiff = hoursBetween(job.createdAt, new Date());
    if (hoursDiff === null || hoursDiff > 24) {
      return sendError(res, "Status can only be deleted within 24 hours", 400);
    }

    // Parse the message key
    const messageKey = JSON.parse(job.messageKey);

    // Delete the status from WhatsApp
    await runWorkerCommand(COMMANDS.DELETE_MESSAGE, {
      jid: job.jid,
      messageKey,
    });

    // Mark the job as status deleted in the database
    await markStatusDeleted(req.params.jobId);

    logger.info(`Status deleted for job ${req.params.jobId}`);
    return sendSuccess(res, null, "Status deleted successfully");
  } catch (error) {
    logger.error({ err: error }, "Delete status error");
    return sendError(res, error.message || error, 500);
  }
}

/**
 * GET /scheduled - Scheduled messages page
 */
export async function showScheduled(req, res) {
  const [upcoming, countByDate] = await Promise.all([
    getUpcomingScheduled(50),
    getScheduledCountByDate(),
  ]);

  res.json({
    success: true,
    data: { user: toUserDto(req.user), upcoming, countByDate },
  });
}

/**
 * GET /logs - System logs page
 */
export async function showLogs(req, res) {
  try {
    const { level, page = 1, limit = 100, file = "app.log" } = req.query;
    const offset = (page - 1) * parseInt(limit, 10);
    const parsedLimit = Math.min(parseInt(limit, 10) || 100, 500);

    // Get list of log files
    const logFiles = logsService.getLogFiles();

    // Get logs from selected file
    const result = await logsService.getLogsFromFile(file, {
      level: level || null,
      limit: parsedLimit,
      offset,
    });

    res.json({
      success: true,
      data: {
        logs: result.logs || [],
        totalLogs: result.total || 0,
        hasMore: result.hasMore || false,
        currentPage: parseInt(page, 10),
        currentLevel: level || "all",
        currentFile: file,
        currentLimit: parsedLimit,
        logFiles: logFiles || [],
      },
    });
  } catch (error) {
    logger.error({ err: error }, "Error rendering logs page");
    res.status(500).json({ success: false, error: error.message });
  }
}

/**
 * GET /logs/:filename/download - Download a log file
 */
export async function downloadLogFile(req, res) {
  try {
    const { filename } = req.params;
    const filePath = await logsService.getLogFilePath(filename);

    if (!filePath) {
      return sendError(res, "Log file not found", 404);
    }

    res.download(filePath, filename);
  } catch (error) {
    logger.error({ err: error }, "Download log file error");
    return sendError(res, error.message, 500);
  }
}

/**
 * DELETE /logs/:filename - Delete a log file
 */
export async function deleteLogFile(req, res) {
  try {
    const { filename } = req.params;
    const deleted = await logsService.deleteLogFile(filename);

    if (!deleted) {
      return sendError(res, "Log file not found", 404);
    }

    return sendSuccess(res, null, "Log file deleted successfully");
  } catch (error) {
    logger.error({ err: error }, "Delete log file error");
    return sendError(res, error.message, 500);
  }
}

/**
 * GET /upload-limits — what the server will accept.
 *
 * The client had no idea what the limits were, so anything it wanted to check
 * before uploading (the share screen does, since it has to explain *why* a
 * shared file is not offered) would have meant a second, drifting copy of the
 * allowlist. This publishes the one in `config.upload` instead. It is not a
 * secret — the operator sets it, and the 400 for a rejected upload already
 * names both the type and the size limit.
 */
export function getUploadLimits(_req, res) {
  return sendSuccess(res, {
    maxFileSize: config.upload.maxFileSize,
    maxFileSizeMb: config.upload.maxFileSizeMb,
    allowedMimeTypes: config.upload.allowedMimeTypes,
    // The `array()` counts the two upload routes are mounted with.
    maxFilesPerMessage: 10,
    maxFilesPerGalleryUpload: 20,
  });
}

/**
 * GET /settings - Settings page
 */
export async function showSettings(req, res) {
  try {
    // Import getSecurityStatus
    const { getSecurityStatus } = await import("../services/auth.js");
    const securityStatus = (await getSecurityStatus(req.user.userId)) || {
      lastLogin: null,
      lastLoginIp: "N/A",
      passwordChangedAt: null,
      activeSessions: 1,
    };

    res.json({
      success: true,
      data: {
        user: toUserDto(req.user),
        securityStatus,
        connectionProxy: await describeWaProxy(),
      },
    });
  } catch (error) {
    logger.error({ err: error }, "Error rendering settings page");
    res.status(500).json({ success: false, error: error.message });
  }
}

/**
 * PUT /settings/proxy — set or remove the WhatsApp connection's proxy.
 *
 * `remove: true` clears it (connect directly). Otherwise `url` is the new
 * proxy address, validated and stored encrypted. A blank `url` without
 * `remove` keeps whatever is saved — that is what lets the page show a masked
 * value and never send the real password back. Applies on the next reconnect.
 */
export async function updateConnectionProxy(req, res) {
  try {
    const { url, remove } = req.body ?? {};

    if (remove) {
      // `initialized` stays true so this cleared state is never re-seeded
      // from .env on the next boot.
      await updateSettings({ "waProxy.urlEncrypted": "" });
      return sendSuccess(res, await describeWaProxy(), "Proxy removed");
    }

    const normalized = normalizeProxyUrl(url);
    if (!normalized) {
      // Blank and not a removal — leave the saved value untouched.
      return sendSuccess(res, await describeWaProxy(), "No changes");
    }

    const problem = proxyUrlError(normalized);
    if (problem) {
      return sendError(
        res,
        problem === "scheme"
          ? "Proxy address must start with http://, https:// or socks5://"
          : "That does not look like a valid proxy address",
        400,
      );
    }

    await updateSettings({
      "waProxy.urlEncrypted": encryptProxyUrl(normalized),
    });
    return sendSuccess(res, await describeWaProxy(), "Proxy saved");
  } catch (error) {
    logger.error({ err: error }, "Error updating proxy settings");
    return sendError(res, error, 500);
  }
}

/**
 * POST /settings/proxy/test — prove where the connection comes out.
 *
 * Reports the public IP seen through the proxy and the server's own, so the
 * operator can compare them. An address in the body is tested instead of the
 * saved one, which is how a proxy can be checked before committing to it.
 */
export async function testConnectionProxy(req, res) {
  try {
    const result = await testProxyConnection(req.body?.url);
    return sendSuccess(res, result);
  } catch (error) {
    logger.error({ err: error }, "Proxy test failed");
    return sendError(res, error, 400);
  }
}

/**
 * GET /api-access - API Access management page
 */
export async function showApiAccess(req, res) {
  const tokens = await apiTokens.listTokens();

  res.json({ success: true, data: { user: toUserDto(req.user), tokens } });
}

export default {
  upload,
  showDashboard,
  showSession,
  showCompose,
  handleCompose,
  validateRecipient,
  getRecipientPreviewProfile,
  showQueue,
  handleCancelJob,
  handleDeleteJob,
  handleDeleteStatus,
  handleRescheduleJob,
  showScheduled,
  showLogs,
  downloadLogFile,
  deleteLogFile,
  showSettings,
  getUploadLimits,
  updateConnectionProxy,
  testConnectionProxy,
  showApiAccess,
};
