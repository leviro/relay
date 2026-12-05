/**
 * One row per campaign recipient.
 *
 * These used to be a `recipients` array embedded in the campaign, which is a
 * fine shape for ten recipients and the wrong one for five thousand:
 *
 *  - **A BSON document is capped at 16 MB.** A recipient carries a JID, a
 *    name, a serialized message key, an error string and two personalized
 *    bodies; at a few hundred bytes each, a large campaign with personalized
 *    text approached the ceiling, and the failure mode was a campaign that
 *    could not be *saved* half way through sending.
 *  - **Every delivery rewrote the whole document.** Marking recipient 4,000 as
 *    sent was a write against a multi-megabyte document, and MongoDB rewrites
 *    the document — so a campaign got slower to update the further it got, and
 *    every one of those writes contended on the same document.
 *  - **Reading one recipient meant loading all of them.** The projections in
 *    `dto/campaign.js` exist entirely to work around that.
 *
 * The `index` is kept rather than replaced by the `_id`, because it is what
 * the BullMQ job id is built from (`campaign-<id>-<index>`) and that id is what
 * makes re-queueing idempotent. It is unique per campaign, so a retried
 * insert cannot produce a second row for one recipient.
 */

import mongoose from "mongoose";

const { Schema, model } = mongoose;

const CampaignRecipientSchema = new Schema(
  {
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "Campaign",
      required: true,
    },
    // Position in the list the operator submitted. Also the last segment of
    // the recipient's BullMQ job id.
    index: { type: Number, required: true },

    // A WhatsApp JID, or a Telegram chat id stored verbatim — the campaign's
    // `platform` says which, and `normalizeJid` would mangle the latter.
    jid: { type: String, required: true },
    name: String,

    status: {
      type: String,
      enum: ["pending", "queued", "sent", "failed"],
      default: "pending",
    },
    error: String,
    sentAt: Date,
    bullmqJobId: String,
    personalizedText: String,
    personalizedCaption: String,
    // The WhatsApp key of the delivered message, serialized the same way
    // MessageQueue stores it. Without it a campaign can never be edited or
    // recalled — WhatsApp addresses both operations by key, not by chat.
    messageKey: String,
    editedAt: Date,
    revokedAt: Date,
    claimAttemptId: String,
    claimLeaseUntil: Date,
  },
  { timestamps: true },
);

// The identity of a recipient within its campaign, and the sort order the
// fan-out pages through.
CampaignRecipientSchema.index({ campaignId: 1, index: 1 }, { unique: true });
// "How is this campaign doing?" and "which rows are still queued?" — asked by
// the detail page's filter and by the edit/recall paths.
CampaignRecipientSchema.index({ campaignId: 1, status: 1 });
// Delivered-and-still-editable, which is a window on `sentAt`.
CampaignRecipientSchema.index({ campaignId: 1, sentAt: -1 });

export const CampaignRecipient = model(
  "CampaignRecipient",
  CampaignRecipientSchema,
);
