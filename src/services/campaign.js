/**
 * Campaign Service
 * Handles campaign creation, queuing with random delays and working hours support
 */

import {
  CAMPAIGN_LIST_PROJECTION,
  toCampaignDetailDto,
  toCampaignDtoList,
} from "../dto/index.js";
import { NOTIFICATION_TYPES } from "../events/notificationEvents.js";
import { WEBHOOK_EVENTS } from "../events/webhookEvents.js";
import { optionalDate } from "../lib/dates.js";
import { cleanupFiles } from "../lib/fileCleanup.js";
import { normalizeJid } from "../lib/jid.js";
import { createLogger } from "../lib/logger.js";
import {
  hasMessageVariables,
  renderForRecipient,
} from "../lib/messageVariables.js";
import { Campaign } from "../models/Campaign.js";
import { Label } from "../models/Label.js";
import { getSettings } from "../models/Settings.js";
import { addCampaignBatch } from "../queues/messageQueue.js";
import { addTelegramCampaignBatch } from "../queues/telegramQueue.js";
import { notify } from "./notifications.js";
import { getRecipientNameMap, recipientPhone } from "./recipientDirectory.js";
import { emitWebhookEvent } from "./webhooks.js";
import { buildCampaignDelays } from "./workingHours.js";

const logger = createLogger("campaign-service");

/**
 * Create a new campaign (does not queue yet)
 */
export async function createCampaign({
  name,
  description = "",
  platform = "whatsapp",
  telegramIdentity = null,
  messageType = "text",
  text,
  caption,
  mediaPaths = [],
  ptt = false,
  delayMinSeconds = 3,
  delayMaxSeconds = 8,
  scheduledStartTime = null,
  source = "manual",
  sourceId = null,
  templateId = null,
  templateVersion = null,
  recipientJids = [], // Array of { jid, name }
  createdBy = "admin",
}) {
  const safeDelayMinSeconds = Math.max(3, Number(delayMinSeconds) || 3);
  const safeDelayMaxSeconds = Math.max(
    safeDelayMinSeconds,
    Number(delayMaxSeconds) || safeDelayMinSeconds,
  );
  // normalizeJid() assumes WhatsApp's own jid shape — it would mangle a
  // Telegram chat id (e.g. turning "-100123..." into "100123...@s.whatsapp.net"
  // by stripping the sign), so Telegram recipients are stored exactly as given.
  const recipients = recipientJids.map((r) => ({
    jid:
      platform === "telegram"
        ? String(r.jid || r).trim()
        : normalizeJid(r.jid || r),
    name: r.name || null,
    status: "pending",
  }));

  // `{{name}}` is answered per recipient, here, for every campaign that has
  // not already been personalized from a spreadsheet. The worker already
  // prefers `personalizedText` over the campaign body, so filling these in is
  // the whole of it — and doing it once at creation means the operator can see
  // in the campaign what each recipient will actually receive.
  if (hasMessageVariables(text, caption)) {
    const names =
      platform === "telegram"
        ? new Map()
        : await getRecipientNameMap(recipients.map((r) => r.jid));
    for (const recipient of recipients) {
      const rendered = renderForRecipient(
        { text, caption },
        {
          name: recipient.name || names.get(recipient.jid) || null,
          phone: platform === "telegram" ? null : recipientPhone(recipient.jid),
          jid: recipient.jid,
        },
      );
      recipient.personalizedText = rendered.text;
      recipient.personalizedCaption = rendered.caption;
    }
  }

  const campaign = await Campaign.create({
    name,
    description,
    platform,
    telegramIdentity: platform === "telegram" ? telegramIdentity : undefined,
    messageType,
    text,
    caption,
    mediaPaths,
    ptt,
    delayMinSeconds: safeDelayMinSeconds,
    delayMaxSeconds: safeDelayMaxSeconds,
    scheduledStartTime: optionalDate(scheduledStartTime, "start time"),
    source,
    sourceId,
    templateId,
    templateVersion,
    recipients,
    totalRecipients: recipients.length,
    status: "draft",
    createdBy,
  });

  logger.info(
    `Campaign created: ${campaign._id} (${recipients.length} recipients)`,
  );
  return campaign;
}

/**
 * Queue all recipients in a campaign with random delays respecting working hours
 */
export async function queueCampaign(
  campaignId,
  { bypassWorkingHours = false } = {},
) {
  const campaign = await Campaign.findById(campaignId);
  if (!campaign) throw new Error("Campaign not found");
  if (campaign.status !== "draft")
    throw new Error(`Campaign is already ${campaign.status}`);

  const settings = await getSettings();
  const startTime = campaign.scheduledStartTime || new Date();
  const minMs = campaign.delayMinSeconds * 1000;
  const maxMs = campaign.delayMaxSeconds * 1000;

  // Build per-recipient delays
  const delays = buildCampaignDelays(
    campaign.recipients.length,
    minMs,
    maxMs,
    startTime,
    bypassWorkingHours ? null : settings, // pass null to skip working hours
  );

  // Mark all recipients as queued
  campaign.recipients.forEach((r, _i) => {
    r.status = "queued";
  });
  campaign.status = "queued";

  // Update actual adjusted start time from first delay
  const adjustedStart = new Date(Date.now() + delays[0]);
  campaign.workingHoursOverride = {
    bypass: bypassWorkingHours,
    adjustedStartTime: adjustedStart,
  };

  await campaign.save();

  // Queue all batch jobs in BullMQ
  const messageData = {
    messageType: campaign.messageType,
    text: campaign.text,
    caption: campaign.caption,
    mediaPaths: campaign.mediaPaths,
    ptt: campaign.ptt,
  };

  const recipients = campaign.recipients.map((r, i) => ({
    jid: r.jid,
    name: r.name,
    index: i,
    messageData:
      r.personalizedText || r.personalizedCaption
        ? {
            text: r.personalizedText || campaign.text,
            caption: r.personalizedCaption || campaign.caption,
          }
        : null,
  }));
  try {
    if (campaign.platform === "telegram") {
      await addTelegramCampaignBatch(
        campaignId.toString(),
        recipients,
        messageData,
        delays,
        campaign.telegramIdentity,
      );
    } else {
      await addCampaignBatch(
        campaignId.toString(),
        recipients,
        messageData,
        delays,
      );
    }
  } catch (error) {
    campaign.status = "draft";
    campaign.recipients.forEach((recipient) => {
      recipient.status = "pending";
    });
    await campaign.save().catch((rollbackError) => {
      logger.error(
        { err: rollbackError, campaignId },
        "Failed to roll back campaign after queue handoff failure",
      );
    });
    throw error;
  }

  logger.info(
    `Campaign ${campaignId} queued: ${recipients.length} jobs, first at ${adjustedStart.toISOString()}`,
  );
  await emitWebhookEvent(WEBHOOK_EVENTS.CAMPAIGN_STARTED, {
    campaignId: String(campaignId),
    name: campaign.name,
    platform: campaign.platform,
    totalRecipients: recipients.length,
    startsAt: adjustedStart.toISOString(),
  });
  void notify({
    type: NOTIFICATION_TYPES.CAMPAIGN_STARTED,
    title: `Campaign started: ${campaign.name}`,
    body: `${campaign.name} — ${recipients.length} recipient(s) queued.`,
    link: "/campaign",
    data: { campaignId: String(campaignId) },
  });
  return campaign;
}

/**
 * Get all campaigns with pagination
 */
export async function getCampaigns({ page = 1, limit = 20, status } = {}) {
  const query = status ? { status } : {};
  // The recipients array is excluded by projection rather than by `-recipients`
  // so MongoDB never has to load it — a campaign can hold tens of thousands of
  // sub-documents.
  const [campaigns, total] = await Promise.all([
    Campaign.find(query, CAMPAIGN_LIST_PROJECTION)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Campaign.countDocuments(query),
  ]);
  return {
    campaigns: toCampaignDtoList(campaigns),
    total,
    page,
    pages: Math.ceil(total / limit),
  };
}

/**
 * A single campaign with a page of its recipients.
 *
 * @param {string} id
 * @param {{recipientOffset?: number, recipientLimit?: number}} [options]
 * @returns {Promise<object|null>}
 */
export async function getCampaignById(
  id,
  { recipientOffset = 0, recipientLimit = 500 } = {},
) {
  const campaign = await Campaign.findById(id).lean();
  return toCampaignDetailDto(campaign, {
    offset: recipientOffset,
    limit: recipientLimit,
  });
}

/**
 * The raw campaign document, for code that queues or mutates it.
 *
 * @param {string} id
 * @returns {Promise<object|null>}
 */
export async function getCampaignRecord(id) {
  return Campaign.findById(id).lean();
}

/**
 * Delete a campaign (only if draft or done)
 */
export async function deleteCampaign(id) {
  const campaign = await Campaign.findById(id);
  if (!campaign) throw new Error("Campaign not found");
  if (["queued", "running"].includes(campaign.status)) {
    throw new Error("Cannot delete a running or queued campaign");
  }
  if (campaign.source !== "template") cleanupFiles(campaign.mediaPaths);
  await campaign.deleteOne();
  return true;
}

/**
 * Update a single recipient status (called by worker after send)
 */
export async function updateRecipientStatus(
  campaignId,
  recipientIndex,
  status,
  { error, sentAt, bullmqJobId, messageKey } = {},
) {
  const update = {
    [`recipients.${recipientIndex}.status`]: status,
  };
  if (error) update[`recipients.${recipientIndex}.error`] = error;
  if (sentAt) update[`recipients.${recipientIndex}.sentAt`] = sentAt;
  if (bullmqJobId)
    update[`recipients.${recipientIndex}.bullmqJobId`] = bullmqJobId;
  if (messageKey)
    update[`recipients.${recipientIndex}.messageKey`] = messageKey;

  // Increment stat counters
  const sentInc = status === "sent" ? 1 : 0;
  const failedInc = status === "failed" ? 1 : 0;

  // The caller only needs the progress counters, so the recipients array is
  // projected out of the response. Returning it would ship the entire
  // recipient list back to the worker once per delivered message.
  const progressProjection = {
    recipients: 0,
  };

  let campaign = await Campaign.findOneAndUpdate(
    {
      _id: campaignId,
      [`recipients.${recipientIndex}.status`]: { $nin: ["sent", "failed"] },
    },
    {
      $set: update,
      $inc: { sentCount: sentInc, failedCount: failedInc },
    },
    { returnDocument: "after", lean: true, projection: progressProjection },
  );

  if (!campaign) {
    campaign = await Campaign.findById(campaignId, progressProjection).lean();
    return campaign;
  }

  // Check if all done
  const allDone =
    campaign.sentCount + campaign.failedCount >= campaign.totalRecipients;
  if (allDone) {
    await Campaign.findByIdAndUpdate(campaignId, { $set: { status: "done" } });
    if (campaign.source !== "template") cleanupFiles(campaign.mediaPaths);
    await emitWebhookEvent(WEBHOOK_EVENTS.CAMPAIGN_COMPLETED, {
      campaignId: String(campaignId),
      name: campaign.name,
      platform: campaign.platform ?? "whatsapp",
      totalRecipients: campaign.totalRecipients,
      sentCount: campaign.sentCount,
      failedCount: campaign.failedCount,
    });
    void notify({
      type: NOTIFICATION_TYPES.CAMPAIGN_COMPLETED,
      title: `Campaign finished: ${campaign.name}`,
      body:
        campaign.failedCount > 0
          ? `${campaign.name} — ${campaign.sentCount} sent, ${campaign.failedCount} failed.`
          : `${campaign.name} — all ${campaign.sentCount} message(s) sent.`,
      link: "/campaign",
      data: { campaignId: String(campaignId) },
    });
  } else {
    // Progress fires per recipient, which is the same cadence the dashboard
    // gets. A subscriber that only wants the outcome subscribes to
    // `campaign.completed` instead — that is what the per-event subscription
    // list is for.
    await emitWebhookEvent(WEBHOOK_EVENTS.CAMPAIGN_PROGRESS, {
      campaignId: String(campaignId),
      platform: campaign.platform ?? "whatsapp",
      totalRecipients: campaign.totalRecipients,
      sentCount: campaign.sentCount,
      failedCount: campaign.failedCount,
      lastStatus: status,
    });
  }

  return campaign;
}

/**
 * Auto-create and queue a campaign from a label send
 */
export async function createCampaignFromLabel(labelId, messageData, options) {
  const label = await Label.findOne({ waId: labelId });
  if (!label) throw new Error("Label not found");
  if (!label.associatedJids?.length)
    throw new Error("Label has no associated chats");

  const recipientJids = label.associatedJids.map((jid) => ({ jid }));
  let campaign = null;
  try {
    campaign = await createCampaign({
      name: `Label: ${label.name}`,
      source: "label",
      sourceId: labelId,
      recipientJids,
      ...messageData,
      ...options,
    });

    await queueCampaign(campaign._id, options);
    return campaign;
  } catch (error) {
    error.mediaPersisted = Boolean(campaign);
    throw error;
  }
}

/**
 * Auto-create and queue a campaign from a local group send
 */
export async function createCampaignFromLocalGroup(
  groupId,
  memberPhones,
  messageData,
  options,
) {
  const recipientJids = memberPhones.map((p) => ({ jid: p.phone_number }));
  let campaign = null;
  try {
    campaign = await createCampaign({
      name: `Group Broadcast #${groupId}`,
      source: "local_group",
      sourceId: groupId.toString(),
      recipientJids,
      ...messageData,
      ...options,
    });

    await queueCampaign(campaign._id, options);
    return campaign;
  } catch (error) {
    error.mediaPersisted = Boolean(campaign);
    throw error;
  }
}
