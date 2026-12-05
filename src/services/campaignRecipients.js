/**
 * Reading and writing campaign recipients, now that they are their own
 * collection rather than an array inside the campaign.
 *
 * Everything here is bounded. Nothing loads a whole campaign's recipients into
 * memory, because "a whole campaign" is up to 5,000 rows on the public API and
 * unbounded from the dashboard — the shape that made the embedded array a
 * problem in the first place. Callers that need to walk them all get
 * {@link eachRecipientChunk}, which pages.
 */

import { createLogger } from "../lib/logger.js";
import {
  EDIT_WINDOW_MINUTES,
  REVOKE_WINDOW_HOURS,
} from "../lib/revisionWindows.js";
import { Campaign } from "../models/Campaign.js";
import { CampaignRecipient } from "../models/CampaignRecipient.js";

const logger = createLogger("campaign-recipients");

/**
 * How many recipients are written, read or queued at a time.
 *
 * 500 is a compromise between round trips and the size of one write: at a few
 * hundred bytes per recipient a chunk is well under MongoDB's 16 MB command
 * limit and under BullMQ's practical `addBulk` size, while a 5,000-recipient
 * campaign still fans out in ten steps rather than one giant one.
 */
export const RECIPIENT_CHUNK = 500;

/** Statuses that mean nothing has been sent to this recipient yet. */
export const UNSENT_STATUSES = ["pending", "queued"];

/**
 * Write a campaign's recipients.
 *
 * @param {string} campaignId
 * @param {Array<object>} recipients in submission order — the array index
 *   becomes the recipient's `index`
 * @returns {Promise<number>} how many were written
 */
export async function insertRecipients(campaignId, recipients) {
  let written = 0;
  for (let start = 0; start < recipients.length; start += RECIPIENT_CHUNK) {
    const chunk = recipients
      .slice(start, start + RECIPIENT_CHUNK)
      .map((recipient, offset) => ({
        ...recipient,
        campaignId,
        index: start + offset,
        status: recipient.status ?? "pending",
      }));
    // `ordered: false` so one duplicate — a retried creation — does not
    // abandon the rest of the chunk. The unique index is what makes that safe.
    await CampaignRecipient.insertMany(chunk, { ordered: false });
    written += chunk.length;
  }
  return written;
}

/**
 * Every recipient of a campaign, a chunk at a time, in submission order.
 *
 * Paged on `index` rather than `skip`, so a fan-out that updates rows as it
 * goes does not shift the window under itself.
 *
 * @param {string} campaignId
 * @param {object} [filter] extra query conditions
 * @param {number} [chunkSize]
 * @returns {AsyncGenerator<object[]>}
 */
export async function* eachRecipientChunk(
  campaignId,
  filter = {},
  chunkSize = RECIPIENT_CHUNK,
) {
  let after = -1;
  for (;;) {
    const chunk = await CampaignRecipient.find({
      campaignId,
      ...filter,
      index: { $gt: after },
    })
      .sort({ index: 1 })
      .limit(chunkSize)
      .lean();

    if (chunk.length === 0) return;
    yield chunk;
    if (chunk.length < chunkSize) return;
    after = chunk.at(-1).index;
  }
}

/**
 * One page of recipients, for the detail view.
 *
 * @param {string} campaignId
 * @param {{offset?: number, limit?: number, status?: string}} [options]
 * @returns {Promise<{recipients: object[], total: number}>}
 */
export async function listRecipients(
  campaignId,
  { offset = 0, limit = 500, status } = {},
) {
  const filter = { campaignId, ...(status ? { status } : {}) };
  const [recipients, total] = await Promise.all([
    CampaignRecipient.find(filter)
      .sort({ index: 1 })
      .skip(Math.max(0, offset))
      .limit(Math.max(1, limit))
      .lean(),
    CampaignRecipient.countDocuments(filter),
  ]);
  return { recipients, total };
}

/**
 * How many of a campaign's messages can still be edited, recalled, or have not
 * gone out at all.
 *
 * One aggregation rather than three queries, and counted over the whole
 * campaign rather than the page on screen: "12 of 4,000 can still be edited"
 * has to be true of the campaign, not of whichever 500 rows are rendered.
 *
 * @param {string} campaignId
 * @param {Date} [now]
 * @returns {Promise<{editable: number, revocable: number, pending: number}>}
 */
export async function recipientRevisionCounts(campaignId, now = new Date()) {
  const editableAfter = new Date(now.getTime() - EDIT_WINDOW_MINUTES * 60_000);
  const revocableAfter = new Date(
    now.getTime() - REVOKE_WINDOW_HOURS * 60 * 60_000,
  );
  // Delivered, not already recalled, and carrying the key WhatsApp addresses
  // an edit or a recall by. Without the key neither operation is possible, so
  // a row without one is not offered.
  const actionable = {
    status: "sent",
    revokedAt: null,
    messageKey: { $nin: [null, ""] },
  };

  const [result] = await CampaignRecipient.aggregate([
    { $match: { campaignId } },
    {
      $facet: {
        pending: [
          { $match: { status: { $in: UNSENT_STATUSES } } },
          { $count: "n" },
        ],
        editable: [
          { $match: { ...actionable, sentAt: { $gte: editableAfter } } },
          { $count: "n" },
        ],
        revocable: [
          { $match: { ...actionable, sentAt: { $gte: revocableAfter } } },
          { $count: "n" },
        ],
      },
    },
  ]);

  return {
    pending: result?.pending?.[0]?.n ?? 0,
    editable: result?.editable?.[0]?.n ?? 0,
    revocable: result?.revocable?.[0]?.n ?? 0,
  };
}

/**
 * Recipients whose delivered message is still inside a window.
 *
 * @param {string} campaignId
 * @param {"edit"|"revoke"} action
 * @param {Date} [now]
 * @returns {AsyncGenerator<object[]>}
 */
export function eachActionableRecipient(campaignId, action, now = new Date()) {
  const windowMinutes =
    action === "edit" ? EDIT_WINDOW_MINUTES : REVOKE_WINDOW_HOURS * 60;
  return eachRecipientChunk(campaignId, {
    status: "sent",
    revokedAt: null,
    messageKey: { $nin: [null, ""] },
    sentAt: { $gte: new Date(now.getTime() - windowMinutes * 60_000) },
  });
}

/**
 * Move every recipient of a campaign to a status.
 *
 * @param {string} campaignId
 * @param {string} status
 * @param {string[]} [from] only rows currently in these statuses
 * @returns {Promise<number>}
 */
export async function setAllRecipientStatuses(campaignId, status, from) {
  const result = await CampaignRecipient.updateMany(
    { campaignId, ...(from ? { status: { $in: from } } : {}) },
    { $set: { status } },
  );
  return result.modifiedCount ?? 0;
}

/**
 * Record the outcome of one send, once.
 *
 * The status guard is what makes a BullMQ retry — or two workers racing —
 * count a recipient a single time: a row already `sent` or `failed` does not
 * match, so the caller learns not to increment the campaign's counters.
 *
 * @param {string} campaignId
 * @param {number} index
 * @param {"sent"|"failed"} status
 * @param {object} [fields]
 * @returns {Promise<boolean>} whether this call was the one that recorded it
 */
export async function recordRecipientOutcome(
  campaignId,
  index,
  status,
  fields = {},
) {
  const set = { status };
  for (const key of [
    "error",
    "sentAt",
    "bullmqJobId",
    "messageKey",
    "editedAt",
    "revokedAt",
  ]) {
    if (fields[key] !== undefined && fields[key] !== null) {
      set[key] = fields[key];
    }
  }

  const filter = { campaignId, index, status: { $nin: ["sent", "failed"] } };
  if (fields.claimAttemptId) {
    filter.claimAttemptId = fields.claimAttemptId;
  }

  const result = await CampaignRecipient.updateOne(filter, {
    $set: set,
    $unset: { claimAttemptId: "", claimLeaseUntil: "" },
  });
  return (result.modifiedCount ?? 0) > 0;
}

/**
 * Exact counts of terminal recipient outcomes for a campaign, backed by the
 * `{ campaignId: 1, status: 1 }` compound index.
 *
 * @param {string|import("mongoose").Types.ObjectId} campaignId
 * @returns {Promise<{sentCount: number, failedCount: number}>}
 */
export async function countRecipientOutcomes(campaignId) {
  const [sentCount, failedCount] = await Promise.all([
    CampaignRecipient.countDocuments({ campaignId, status: "sent" }),
    CampaignRecipient.countDocuments({ campaignId, status: "failed" }),
  ]);
  return { sentCount, failedCount };
}

/**
 * Stamp a recipient with the outcome of a revision fan-out job.
 *
 * @param {string} campaignId
 * @param {number} index
 * @param {"editedAt"|"revokedAt"} field
 */
export async function stampRecipient(campaignId, index, field) {
  await CampaignRecipient.updateOne(
    { campaignId, index },
    { $set: { [field]: new Date() } },
  );
}

/**
 * Write personalized bodies for a batch of recipients.
 *
 * @param {string} campaignId
 * @param {Array<{index: number, text?: string, caption?: string}>} entries
 */
export async function setPersonalizedBodies(campaignId, entries) {
  if (entries.length === 0) return;
  for (let start = 0; start < entries.length; start += RECIPIENT_CHUNK) {
    await CampaignRecipient.bulkWrite(
      entries.slice(start, start + RECIPIENT_CHUNK).map((entry) => ({
        updateOne: {
          filter: { campaignId, index: entry.index },
          update: {
            $set: {
              personalizedText: entry.text,
              personalizedCaption: entry.caption,
            },
          },
        },
      })),
      { ordered: false },
    );
  }
}

/** @param {string} campaignId */
export async function deleteRecipients(campaignId) {
  await CampaignRecipient.deleteMany({ campaignId });
}

/**
 * Move any campaign still holding an embedded `recipients` array into this
 * collection.
 *
 * Idempotent, and safe to run from more than one process: each recipient is an
 * upsert keyed on `(campaignId, index)`, and the array is only unset once its
 * rows are in place. Runs at start-up in both the API and the worker, so a
 * campaign detail page opened before the worker came up is not empty.
 *
 * @returns {Promise<{campaigns: number, recipients: number}>}
 */
export async function migrateEmbeddedRecipients() {
  const summary = { campaigns: 0, recipients: 0 };

  for (;;) {
    // One at a time: a campaign carries its whole recipient array with it, and
    // the point of this migration is that such an array can be enormous.
    const campaign = await Campaign.findOne(
      { recipients: { $exists: true, $ne: [] } },
      { recipients: 1 },
    ).lean();
    if (!campaign) break;

    const rows = campaign.recipients ?? [];
    for (let start = 0; start < rows.length; start += RECIPIENT_CHUNK) {
      await CampaignRecipient.bulkWrite(
        rows.slice(start, start + RECIPIENT_CHUNK).map((recipient, offset) => ({
          updateOne: {
            filter: { campaignId: campaign._id, index: start + offset },
            update: {
              $setOnInsert: {
                campaignId: campaign._id,
                index: start + offset,
                ...recipient,
              },
            },
            upsert: true,
          },
        })),
        { ordered: false },
      );
    }

    await Campaign.updateOne(
      { _id: campaign._id },
      { $unset: { recipients: "" } },
    );
    summary.campaigns++;
    summary.recipients += rows.length;
  }

  if (summary.campaigns > 0) {
    logger.info(summary, "Embedded campaign recipients migrated");
  }
  return summary;
}

export default {
  insertRecipients,
  eachRecipientChunk,
  listRecipients,
  recipientRevisionCounts,
  eachActionableRecipient,
  setAllRecipientStatuses,
  recordRecipientOutcome,
  countRecipientOutcomes,
  stampRecipient,
  setPersonalizedBodies,
  deleteRecipients,
  migrateEmbeddedRecipients,
  RECIPIENT_CHUNK,
};
