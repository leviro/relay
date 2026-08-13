/**
 * Editing and recalling messages after they have been composed.
 *
 * A message the operator wants to change is in one of two states, and the two
 * are not variations of one operation — they are different systems:
 *
 * - **Still queued.** Nothing has reached WhatsApp. The fix is to rewrite the
 *   MongoDB record and replace the BullMQ job so the *new* text is what gets
 *   sent. No WhatsApp call happens at all, and there is no time limit.
 * - **Already delivered.** WhatsApp addresses an edit or a recall by the
 *   original message's key, so this needs the stored `messageKey` and is bound
 *   by WhatsApp's own windows (below). It runs on the worker, which is the only
 *   process holding the Baileys socket.
 *
 * Conflating them is the mistake this module exists to prevent: "edit" on a
 * scheduled message must not try to revoke anything, and "edit" on a delivered
 * one must not quietly rewrite history the recipient already read.
 */

import { COMMANDS } from "../events/channels.js";
import {
  contentGap,
  INTERACTIVE_TYPES as EDITABLE_INTERACTIVE,
  typeRefusal,
} from "../lib/editableTypes.js";
import {
  interactivePreviewText,
  normalizeInteractivePayload,
} from "../lib/interactiveMessage.js";
import { createLogger } from "../lib/logger.js";
import {
  EDIT_WINDOW_MINUTES,
  EDITABLE_QUEUED,
  parseMessageKey,
  REVOKE_WINDOW_HOURS,
  revisionCapabilities,
} from "../lib/revisionWindows.js";
import { toWhatsApp } from "../lib/richText.js";
import { Campaign } from "../models/Campaign.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { runWorkerCommand } from "../queues/commandQueue.js";
import { addCampaignRevisionBatch, JobNames } from "../queues/messageQueue.js";
import {
  eachActionableRecipient,
  eachRecipientChunk,
  stampRecipient,
  UNSENT_STATUSES,
} from "./campaignRecipients.js";

const logger = createLogger("message-revisions");

export {
  EDIT_WINDOW_MINUTES,
  parseMessageKey,
  REVOKE_WINDOW_HOURS,
  revisionCapabilities,
};

/**
 * How each destination rule is worded when it refuses a retype.
 *
 * `editableTypes.js` returns a key rather than a sentence so the DTO can hand
 * the same verdict to the client's catalogue; this is the API's wording of it.
 */
const TYPE_REFUSALS = {
  channel: (type) => `A channel cannot carry a ${type} message`,
  status: (type) => `A status update cannot carry a ${type} message`,
  telegram: (type) => `Telegram cannot send a ${type} message`,
  telegramPersonal: (type) =>
    `The Telegram personal account cannot send a ${type} message — send it from the bot`,
  unknown: (type) => `${type} is not a message type this app can send`,
};

/** Which half of the content the request left out. */
const CONTENT_GAPS = {
  text: () => "Replacement text is required",
  media: (type) => `A ${type} message needs a file`,
  album: () => "An album needs at least two files",
  interactive: (type) => `A ${type} needs its own editor, not a text box`,
};

/**
 * The files a job currently holds, whichever field they are in.
 *
 * An album keeps them in `mediaPaths` and everything else in `mediaPath`, and
 * an edit that only changes the caption has to carry them through unchanged.
 *
 * @param {object} job
 * @returns {string[]}
 */
function currentMediaPaths(job) {
  if (Array.isArray(job.mediaPaths) && job.mediaPaths.length > 0) {
    return job.mediaPaths;
  }
  return job.mediaPath ? [job.mediaPath] : [];
}

/**
 * The words a job is carrying, wherever the send path keeps them.
 *
 * `text` for a text message, `caption` for media — so retyping one into the
 * other has to move the body across rather than lose it.
 *
 * @param {object} job
 * @returns {string}
 */
function bodyOf(job) {
  return (job.type === "text" ? job.text : job.caption) || "";
}

// ──────────────────────────────────────────────────────────────
// Single messages
// ──────────────────────────────────────────────────────────────

/**
 * Rewrite a single message — before it is sent if it is still queued, on
 * WhatsApp itself if it is already delivered.
 *
 * @param {string} jobId
 * @param {{text?: string, caption?: string}} content
 * @returns {Promise<{mode: "queued"|"sent", job: object}>}
 */
export async function editJobMessage(
  jobId,
  { text, caption, interactive, type, mediaPaths } = {},
) {
  const job = await MessageQueue.findOne({ jobId }).lean();
  if (!job) throw new Error("Job not found");

  const capabilities = revisionCapabilities(job);

  if (capabilities.queued) {
    /**
     * The type the message will have after this edit.
     *
     * Nothing has been sent, so there is no reason it has to be the one it
     * started with — an operator who scheduled a photo and now wants a video
     * used to have to cancel and rebuild the whole send from the compose
     * page, losing the recipient, the time and the recurrence, none of which
     * they wanted to change.
     *
     * What does not change is the destination, so the destination's rules are
     * re-applied here rather than trusted from the dialog: a request can name
     * any type it likes, and `document` on a channel is a send WhatsApp
     * refuses hours later at the scheduled time with nobody watching.
     */
    const nextType = type ?? job.type ?? "text";
    const retyping = nextType !== job.type;

    const refusal = typeRefusal(nextType, {
      platform: "whatsapp",
      jid: job.jid,
    });
    if (refusal) throw new Error(TYPE_REFUSALS[refusal](nextType));

    if (!retyping && !capabilities.canEdit) {
      throw new Error(`A ${job.type} message cannot be edited`);
    }

    const update = {};
    const wantsInteractive = EDITABLE_INTERACTIVE.includes(nextType);
    // Replacement files when the request carried any, otherwise whatever the
    // job is already holding — "change the caption" must not drop the photo.
    const nextMedia = Array.isArray(mediaPaths)
      ? mediaPaths
      : currentMediaPaths(job);

    const gap = contentGap(nextType, {
      text: wantsInteractive ? undefined : (text ?? caption ?? bodyOf(job)),
      mediaPaths: nextMedia,
      interactive: wantsInteractive
        ? (interactive ?? (job.type === nextType ? job.interactive : null))
        : undefined,
    });
    if (gap) throw new Error(CONTENT_GAPS[gap](nextType));

    if (wantsInteractive) {
      const payload =
        interactive ?? (job.type === nextType ? job.interactive : null);
      // Validated by the same builder the send path uses, so an edit cannot
      // put a shape into the queue that the compose form would have refused.
      update.interactive = normalizeInteractivePayload(nextType, payload);
      // Kept in step so the queue row, the mirror and any fallback client all
      // read the new content rather than the old rendering.
      update.text = interactivePreviewText(nextType, update.interactive);
      update.caption = null;
    } else {
      /**
       * The body, in whichever field the new shape reads it from — and
       * **null in the other one**, unconditionally when the type changed.
       *
       * The earlier version only cleared the unused field when the request had
       * omitted the corresponding one, which the dialog never does: it always
       * sends a caption for a media type. So retyping a poll to an image wrote
       * the caption and left `text` holding the poll's rendered question,
       * which `messageMirror` then sends as the photo's caption. Deciding the
       * whole pair here rather than patching one half of it is what makes that
       * unrepresentable.
       */
      const body = retyping
        ? ((nextType === "text" ? text : caption) ?? bodyOf(job))
        : undefined;

      if (retyping) {
        update.interactive = null;
        update.text = nextType === "text" ? body : null;
        update.caption = nextType === "text" ? null : body;
      } else {
        if (text !== undefined) update.text = text;
        if (caption !== undefined) update.caption = caption;
      }
    }

    if (retyping) update.type = nextType;
    /**
     * The files, normalized whenever the request replaced them **or** the type
     * changed.
     *
     * An album keeps its files in `mediaPaths` and every other type in
     * `mediaPath`, so retyping an album to an image without uploading anything
     * used to leave `mediaPath` null beside a populated `mediaPaths` — a
     * record that contradicts its own type, whose picture the DTO and the
     * details dialog both read as absent, and which only sends at all because
     * the processor falls back to `mediaPaths[0]`.
     */
    if (mediaPaths !== undefined || retyping) {
      update.mediaPath = nextMedia[0] ?? null;
      update.mediaPaths = nextType === "album" ? nextMedia : [];
    }
    if (mediaPaths !== undefined) {
      // The gallery ids described the files being replaced, so they no longer
      // describe anything. Keeping them would make the details dialog show a
      // picture that is not the one queued. A retype that reuses the same
      // files keeps them — they still describe what is there.
      update.galleryItemIds = [];
    }

    if (Object.keys(update).length === 0) {
      throw new Error("Nothing to change");
    }

    // MongoDB first, then BullMQ. The other order can leave a queued job
    // carrying text that the record no longer has, which is the version the
    // recipient would actually receive.
    const updated = await MessageQueue.findOneAndUpdate(
      { jobId, status: { $in: EDITABLE_QUEUED } },
      { $set: update },
      { returnDocument: "after" },
    ).lean();
    if (!updated) {
      throw new Error("The message started sending before it could be edited");
    }

    const { replaceStoredMessageJob } = await import(
      "../queues/messageQueue.js"
    );
    await replaceStoredMessageJob(updated);
    logger.info({ jobId }, "Queued message rewritten before sending");
    // `previous` so the caller can delete files this edit replaced. It cannot
    // work that out from `updated` — the old paths are gone from it — and it
    // must not delete them before this point, since the queue reads the record
    // and a failed write would leave a job pointing at a file that is gone.
    return { mode: "queued", job: updated, previous: job };
  }

  if (!capabilities.canEdit) {
    throw new Error(
      job.jid === "status@broadcast"
        ? "A status update cannot be edited"
        : `A delivered message can only be edited within ${EDIT_WINDOW_MINUTES} minutes`,
    );
  }

  const body = text ?? caption;
  if (!body) throw new Error("Replacement text is required");

  await runWorkerCommand(COMMANDS.EDIT_MESSAGE, {
    jid: job.jid,
    messageKey: parseMessageKey(job.messageKey),
    // Stored text is canonical markdown; WhatsApp needs its own rendering, the
    // same conversion the original send went through.
    text: toWhatsApp(body),
  });

  const field = job.type === "text" ? "text" : "caption";
  const updated = await MessageQueue.findOneAndUpdate(
    { jobId },
    { $set: { [field]: body, editedAt: new Date() } },
    { returnDocument: "after" },
  ).lean();
  logger.info({ jobId }, "Delivered message edited on WhatsApp");
  return { mode: "sent", job: updated };
}

/**
 * Recall a single delivered message ("delete for everyone").
 *
 * @param {string} jobId
 * @returns {Promise<object>} the updated record
 */
export async function revokeJobMessage(jobId) {
  const job = await MessageQueue.findOne({ jobId }).lean();
  if (!job) throw new Error("Job not found");

  const { canRevoke } = revisionCapabilities(job);
  if (!canRevoke) {
    if (!job.messageKey) throw new Error("This message has no WhatsApp key");
    if (job.revokedAt) throw new Error("This message was already recalled");
    throw new Error(
      `A message can only be deleted for everyone within ${REVOKE_WINDOW_HOURS} hours`,
    );
  }

  await runWorkerCommand(COMMANDS.DELETE_MESSAGE, {
    jid: job.jid,
    messageKey: parseMessageKey(job.messageKey),
  });

  const updated = await MessageQueue.findOneAndUpdate(
    { jobId },
    { $set: { revokedAt: new Date() } },
    { returnDocument: "after" },
  ).lean();
  logger.info({ jobId }, "Delivered message recalled");
  return updated;
}

// ──────────────────────────────────────────────────────────────
// Campaigns
// ──────────────────────────────────────────────────────────────

/**
 * A fan-out ceiling. Editing N delivered messages is N sends as far as
 * WhatsApp is concerned, and a campaign can hold far more recipients than an
 * account should address in one burst. Reported back rather than applied
 * silently, so the operator knows the correction did not reach everyone.
 */
const MAX_REVISION_TARGETS = 2000;

/**
 * The indices of recipients whose message has not gone out yet.
 *
 * @param {string} campaignId
 * @returns {Promise<number[]>}
 */
async function pendingRecipientIndices(campaignId) {
  const indices = [];
  for await (const chunk of eachRecipientChunk(campaignId, {
    status: { $in: UNSENT_STATUSES },
  })) {
    for (const recipient of chunk) {
      indices.push(recipient.index);
      if (indices.length >= MAX_REVISION_TARGETS) return indices;
    }
  }
  return indices;
}

/**
 * Recipients whose delivered message can still be acted on.
 *
 * Collected a chunk at a time from the recipient collection — the window is a
 * query on `sentAt` now rather than a scan of an embedded array — and capped,
 * because a fan-out of N edits is N WhatsApp sends and the operator should be
 * told when it was truncated rather than silently addressing a subset.
 *
 * @param {string} campaignId
 * @param {"edit"|"revoke"} action
 * @returns {Promise<{targets: object[], truncated: boolean}>}
 */
async function collectActionable(campaignId, action) {
  const targets = [];
  let truncated = false;

  for await (const chunk of eachActionableRecipient(campaignId, action)) {
    for (const recipient of chunk) {
      // The window query is a `sentAt` range; the key still has to parse,
      // since a malformed one cannot address anything.
      if (!parseMessageKey(recipient.messageKey)) continue;
      if (targets.length >= MAX_REVISION_TARGETS) {
        truncated = true;
        break;
      }
      targets.push(recipient);
    }
    if (truncated) break;
  }

  return { targets, truncated };
}

/**
 * A campaign's messages went out spaced apart on purpose; the edits have to be
 * spaced too. Reusing the campaign's own delay range keeps the fan-out inside
 * the same sending rhythm rather than bursting.
 */
function revisionDelays(campaign, count) {
  const minMs = Math.max(1, campaign.delayMinSeconds || 3) * 1000;
  const maxMs = Math.max(minMs, (campaign.delayMaxSeconds || 8) * 1000);
  let elapsed = 0;
  return Array.from({ length: count }, () => {
    const current = elapsed;
    elapsed += minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
    return current;
  });
}

/**
 * Change what a campaign says.
 *
 * A running campaign straddles both worlds at once, so this does both things in
 * one call: recipients whose message is still waiting in the queue have their
 * job data rewritten and never see an edit marker at all, and recipients whose
 * message already landed get a WhatsApp edit. Doing only the second half would
 * leave the tail of the campaign still sending the wrong text — which is the
 * bug an operator correcting a typo mid-send is racing against.
 *
 * Refused when the campaign was personalized: each recipient received text
 * built from their own spreadsheet row, and one replacement body would
 * overwrite all of that with the same string. Recalling is still allowed —
 * that loses nothing.
 *
 * @param {string} campaignId
 * @param {string} text the new body, canonical markdown
 * @returns {Promise<{queued: number, rewritten: number, skipped: number,
 *   revision: number}>}
 */
export async function editCampaignMessages(campaignId, text) {
  if (!text || !String(text).trim()) {
    throw new Error("Replacement text is required");
  }
  const campaign = await Campaign.findById(campaignId).lean();
  if (!campaign) throw new Error("Campaign not found");
  if (campaign.platform !== "whatsapp") {
    throw new Error("Only WhatsApp campaigns can be edited after sending");
  }
  if (campaign.personalized) {
    throw new Error(
      "This campaign was personalized per recipient — one replacement text would overwrite every personalization",
    );
  }

  const pending = await pendingRecipientIndices(campaignId);
  const { targets, truncated } = await collectActionable(campaignId, "edit");

  if (pending.length === 0 && targets.length === 0) {
    throw new Error(
      `Nothing left to change: no message is still queued, and none was delivered inside the ${EDIT_WINDOW_MINUTES}-minute edit window`,
    );
  }

  // The campaign document is the source of truth for anything queued later
  // (a retry re-reads it), so it is updated whichever half applies.
  const { revision } = await bumpRevision(campaignId, { text });

  const { rewriteQueuedCampaignJobs } = await import(
    "../queues/messageQueue.js"
  );
  const { rewritten } = pending.length
    ? await rewriteQueuedCampaignJobs(String(campaignId), pending, { text })
    : { rewritten: 0 };

  if (targets.length > 0) {
    const rendered = toWhatsApp(text);
    await addCampaignRevisionBatch(
      String(campaignId),
      JobNames.EDIT_MESSAGE,
      targets.map((recipient) => ({
        index: recipient.index,
        jid: recipient.jid,
        messageKey: parseMessageKey(recipient.messageKey),
        text: rendered,
      })),
      revisionDelays(campaign, targets.length),
      revision,
    );
  }

  logger.info(
    { campaignId, rewritten, edited: targets.length, truncated },
    "Campaign message changed",
  );
  return {
    queued: targets.length,
    rewritten,
    skipped: Math.max(
      0,
      (campaign.totalRecipients ?? 0) - targets.length - rewritten,
    ),
    truncated,
    revision,
  };
}

/**
 * Recall every delivered message of a campaign.
 *
 * @param {string} campaignId
 * @returns {Promise<{queued: number, skipped: number, revision: number}>}
 */
export async function revokeCampaignMessages(campaignId) {
  const campaign = await Campaign.findById(campaignId).lean();
  if (!campaign) throw new Error("Campaign not found");
  if (campaign.platform !== "whatsapp") {
    throw new Error("Only WhatsApp campaigns can be recalled");
  }

  const { targets, truncated } = await collectActionable(campaignId, "revoke");
  if (targets.length === 0) {
    throw new Error(
      `No delivered message is still inside the ${REVOKE_WINDOW_HOURS}-hour recall window`,
    );
  }

  const entries = targets.map((recipient) => ({
    index: recipient.index,
    jid: recipient.jid,
    messageKey: parseMessageKey(recipient.messageKey),
  }));

  const { revision } = await bumpRevision(campaignId);
  await addCampaignRevisionBatch(
    String(campaignId),
    JobNames.REVOKE_MESSAGE,
    entries,
    revisionDelays(campaign, entries.length),
    revision,
  );

  return {
    queued: entries.length,
    skipped: Math.max(0, (campaign.totalRecipients ?? 0) - entries.length),
    truncated,
    revision,
  };
}

/**
 * @param {string} campaignId
 * @param {object} [set] extra fields to write in the same update
 */
async function bumpRevision(campaignId, set = {}) {
  const updated = await Campaign.findByIdAndUpdate(
    campaignId,
    {
      $inc: { revision: 1 },
      ...(Object.keys(set).length ? { $set: set } : {}),
    },
    { returnDocument: "after", projection: { revision: 1 } },
  ).lean();
  return { revision: updated?.revision ?? 1 };
}

/**
 * Record the outcome of one fan-out job against its recipient. Called from the
 * worker, which is why it lives here rather than in the campaign service — the
 * campaign service's own recipient writer owns the send counters, and a
 * revision must not touch those.
 *
 * @param {string} campaignId
 * @param {number} recipientIndex
 * @param {"edited"|"revoked"} outcome
 */
export async function markRecipientRevision(
  campaignId,
  recipientIndex,
  outcome,
) {
  await stampRecipient(
    campaignId,
    recipientIndex,
    outcome === "revoked" ? "revokedAt" : "editedAt",
  );
}
