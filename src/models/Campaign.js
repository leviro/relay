/**
 * Campaign Model
 * Bulk broadcast campaigns with progress tracking
 */

import mongoose from "mongoose";

const { Schema, model } = mongoose;

/**
 * **Legacy.** Recipients live in their own collection now — see
 * [CampaignRecipient](./CampaignRecipient.js) for why. This stays declared so
 * `migrateEmbeddedRecipients()` can read what older installations wrote;
 * nothing else touches it, and the migration unsets the field once its rows
 * are in place.
 */
const LegacyRecipientSchema = new Schema(
  {
    jid: { type: String, required: true },
    name: String,
    status: String,
    error: String,
    sentAt: Date,
    bullmqJobId: String,
    personalizedText: String,
    personalizedCaption: String,
    messageKey: String,
    editedAt: Date,
    revokedAt: Date,
  },
  { _id: false },
);

const WorkingHoursOverrideSchema = new Schema(
  {
    bypass: { type: Boolean, default: false }, // Send outside working hours
    adjustedStartTime: Date, // When the campaign was adjusted to start
  },
  { _id: false },
);

const CampaignSchema = new Schema(
  {
    name: { type: String, required: true },
    description: String,

    // Which platform this campaign sends over. WhatsApp campaigns are
    // unaffected by these two fields (they default away). Telegram campaigns
    // additionally pick which connected identity sends: the bot (queued,
    // token-based) or the personal account (a real user, MTProto).
    // `recipients[].jid` is reused for the Telegram chat id — it's a
    // schema-free String either way, so no separate field was worth adding.
    platform: {
      type: String,
      enum: ["whatsapp", "telegram"],
      default: "whatsapp",
    },
    telegramIdentity: {
      type: String,
      enum: ["bot", "personal"],
    },

    // Message content
    messageType: {
      type: String,
      enum: ["text", "image", "video", "audio", "document", "album"],
      default: "text",
    },
    text: String,
    caption: String,
    mediaPaths: [String],
    ptt: { type: Boolean, default: false },

    // Delivery settings
    delayMinSeconds: { type: Number, default: 3, min: 1 },
    delayMaxSeconds: { type: Number, default: 8, min: 1 },

    // Working hours
    scheduledStartTime: Date, // When the first message should fire
    workingHoursOverride: WorkingHoursOverrideSchema,

    // Source info (label, local group, manual)
    source: {
      type: String,
      enum: ["label", "local_group", "manual", "template"],
      default: "manual",
    },
    sourceId: String, // Label waId or LocalGroup id if applicable

    // Template provenance. `templateVersion` pins the exact TemplateVersion
    // snapshot this campaign was built from, so editing the template afterwards
    // cannot change what a queued or running campaign sends.
    templateId: { type: Schema.Types.ObjectId, ref: "Template" },
    templateVersion: { type: Number, min: 1 },

    // Status
    status: {
      type: String,
      enum: ["draft", "queued", "running", "paused", "done", "failed"],
      default: "draft",
    },
    completedAt: Date,

    // Read only by the migration. See LegacyRecipientSchema above.
    recipients: { type: [LegacyRecipientSchema], select: false },

    // Bumped on every bulk edit or recall. It is the revision, not a clock,
    // that makes the fan-out job IDs in `addCampaignRevisionBatch` idempotent.
    revision: { type: Number, default: 0 },

    // Stats (denormalized for dashboard performance)
    totalRecipients: { type: Number, default: 0 },
    sentCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    // Whether any recipient carries its own rendered body. Stored rather than
    // derived because deciding it used to mean scanning every recipient, and
    // it is the one thing that makes a bulk edit impossible — one replacement
    // body would overwrite each recipient's own text.
    personalized: { type: Boolean, default: false },

    createdBy: String, // Admin username
  },
  { timestamps: true },
);

// Indexes
CampaignSchema.index({ status: 1, createdAt: -1 });
CampaignSchema.index({ createdAt: -1 });
// "Which campaigns used this template?" — asked before archiving a template.
CampaignSchema.index({ templateId: 1, templateVersion: 1 });

export const Campaign = model("Campaign", CampaignSchema);
