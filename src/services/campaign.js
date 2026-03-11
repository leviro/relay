/**
 * Campaign Service
 * Handles campaign creation, queuing with random delays and working hours support
 */

import { Campaign } from "../models/Campaign.js";
import { Label } from "../models/Label.js";
import { getSettings } from "../models/Settings.js";
import { buildCampaignDelays } from "./workingHours.js";
import {
  addCampaignBatch,
  addTextJob,
  addMediaJob,
  addAlbumJob,
  JobNames,
} from "../queues/messageQueue.js";
import { normalizeJid } from "./whatsapp.js";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("campaign-service");

/**
 * Create a new campaign (does not queue yet)
 */
export async function createCampaign({
  name,
  description = "",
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
  recipientJids = [], // Array of { jid, name }
  createdBy = "admin",
}) {
  const recipients = recipientJids.map((r) => ({
    jid: normalizeJid(r.jid || r),
    name: r.name || null,
    status: "pending",
  }));

  const campaign = await Campaign.create({
    name,
    description,
    messageType,
    text,
    caption,
    mediaPaths,
    ptt,
    delayMinSeconds,
    delayMaxSeconds,
    scheduledStartTime: scheduledStartTime
      ? new Date(scheduledStartTime)
      : null,
    source,
    sourceId,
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
  campaign.recipients.forEach((r, i) => {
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
  }));
  await addCampaignBatch(
    campaignId.toString(),
    recipients,
    messageData,
    delays,
  );

  logger.info(
    `Campaign ${campaignId} queued: ${recipients.length} jobs, first at ${adjustedStart.toISOString()}`,
  );
  return campaign;
}

/**
 * Get all campaigns with pagination
 */
export async function getCampaigns({ page = 1, limit = 20, status } = {}) {
  const query = status ? { status } : {};
  const [campaigns, total] = await Promise.all([
    Campaign.find(query)
      .select("-recipients") // Exclude recipients array for list view (heavy)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Campaign.countDocuments(query),
  ]);
  return { campaigns, total, page, pages: Math.ceil(total / limit) };
}

/**
 * Get a single campaign with all recipients
 */
export async function getCampaignById(id) {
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
  { error, sentAt, bullmqJobId } = {},
) {
  const update = {
    [`recipients.${recipientIndex}.status`]: status,
  };
  if (error) update[`recipients.${recipientIndex}.error`] = error;
  if (sentAt) update[`recipients.${recipientIndex}.sentAt`] = sentAt;
  if (bullmqJobId)
    update[`recipients.${recipientIndex}.bullmqJobId`] = bullmqJobId;

  // Increment stat counters
  const sentInc = status === "sent" ? 1 : 0;
  const failedInc = status === "failed" ? 1 : 0;

  const campaign = await Campaign.findByIdAndUpdate(
    campaignId,
    {
      $set: update,
      $inc: { sentCount: sentInc, failedCount: failedInc },
    },
    { new: true, lean: true },
  );

  if (!campaign) return null;

  // Check if all done
  const allDone =
    campaign.sentCount + campaign.failedCount >= campaign.totalRecipients;
  if (allDone) {
    await Campaign.findByIdAndUpdate(campaignId, { $set: { status: "done" } });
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
  const campaign = await createCampaign({
    name: `Label: ${label.name}`,
    source: "label",
    sourceId: labelId,
    recipientJids,
    ...messageData,
    ...options,
  });

  await queueCampaign(campaign._id, options);
  return campaign;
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
  const campaign = await createCampaign({
    name: `Group Broadcast #${groupId}`,
    source: "local_group",
    sourceId: groupId.toString(),
    recipientJids,
    ...messageData,
    ...options,
  });

  await queueCampaign(campaign._id, options);
  return campaign;
}
