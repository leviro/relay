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
import {
  deleteRecipients,
  eachRecipientChunk,
  insertRecipients,
  listRecipients,
  recipientRevisionCounts,
  recordRecipientOutcome,
  setAllRecipientStatuses,
  UNSENT_STATUSES,
} from "./campaignRecipients.js";
import { notify } from "./notifications.js";
import { getRecipientNameMap, recipientPhone } from "./recipientDirectory.js";
import { emitWebhookEvent } from "./webhooks.js";
import { buildCampaignDelays } from "./workingHours.js";

const logger = createLogger("campaign-service");

/**
 * The most recipients one campaign may be created with.
 *
 * The public API enforced this and the dashboard did not, so the same service
 * had two different contracts depending on which door the request came
 * through. It lives here now, where both doors pass.
 */
export const MAX_CAMPAIGN_RECIPIENTS = 5_000;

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
  if (recipientJids.length > MAX_CAMPAIGN_RECIPIENTS) {
    throw new Error(
      `At most ${MAX_CAMPAIGN_RECIPIENTS} recipients per campaign`,
    );
  }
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
    totalRecipients: recipients.length,
    personalized: recipients.some(
      (r) => r.personalizedText || r.personalizedCaption,
    ),
    status: "draft",
    createdBy,
  });

  // Written after the campaign exists so every row has something to point at.
  // A failure here leaves a draft with fewer recipients than it claims, which
  // the operator can see and delete — the alternative, writing them into the
  // campaign itself, is the 16 MB document this collection exists to avoid.
  try {
    await insertRecipients(campaign._id, recipients);
  } catch (error) {
    await Campaign.deleteOne({ _id: campaign._id }).catch(() => {});
    await deleteRecipients(campaign._id).catch(() => {});
    throw error;
  }

  logger.info(
    `Campaign created: ${campaign._id} (${recipients.length} recipients)`,
  );
  return campaign;
}

/**
 * Queue all recipients in a campaign with random delays respecting working
 * hours.
 *
 * The fan-out walks the recipient collection in chunks rather than building
 * one array of every recipient and one `addBulk` of every job. For a
 * 5,000-recipient campaign the old shape held the whole list, its mapped copy
 * and 5,000 BullMQ job descriptors in memory at once, on top of a campaign
 * document that already contained all of it.
 *
 * A failure part way through leaves some jobs queued. That is recoverable
 * rather than corrupt: the job ids are deterministic
 * (`campaign-<id>-<index>`), so re-queueing the campaign adds only what is
 * missing, and the rollback below puts the campaign back into `draft` so the
 * operator can do exactly that.
 */
export async function queueCampaign(
  campaignId,
  { bypassWorkingHours = false } = {},
) {
  const campaign = await Campaign.findById(campaignId).lean();
  if (!campaign) throw new Error("Campaign not found");
  if (campaign.status !== "draft")
    throw new Error(`Campaign is already ${campaign.status}`);

  const settings = await getSettings();
  const startTime = campaign.scheduledStartTime || new Date();
  const minMs = campaign.delayMinSeconds * 1000;
  const maxMs = campaign.delayMaxSeconds * 1000;
  const total = campaign.totalRecipients ?? 0;

  // One number per recipient — cheap even at scale, and it has to be built in
  // one pass because each delay depends on the one before it.
  const delays = buildCampaignDelays(
    total,
    minMs,
    maxMs,
    startTime,
    bypassWorkingHours ? null : settings, // pass null to skip working hours
  );

  const adjustedStart = new Date(Date.now() + (delays[0] ?? 0));
  // `findOneAndUpdate` rather than `updateOne`, because this function's return
  // value is what the endpoints render. Returning the document read at the top
  // meant `POST /campaigns/{id}/queue` answered 200 with `status: "draft"` for
  // a campaign it had just queued — and an integration that polls the DTO it
  // was handed reads that as "the call did nothing" and calls it again.
  const queuedCampaign = await Campaign.findOneAndUpdate(
    { _id: campaignId },
    {
      $set: {
        status: "queued",
        workingHoursOverride: {
          bypass: bypassWorkingHours,
          adjustedStartTime: adjustedStart,
        },
      },
    },
    { returnDocument: "after" },
  ).lean();
  await setAllRecipientStatuses(campaignId, "queued", UNSENT_STATUSES);

  const messageData = {
    messageType: campaign.messageType,
    text: campaign.text,
    caption: campaign.caption,
    mediaPaths: campaign.mediaPaths,
    ptt: campaign.ptt,
  };

  let queued = 0;
  try {
    for await (const chunk of eachRecipientChunk(campaignId)) {
      const recipients = chunk.map((r) => ({
        jid: r.jid,
        name: r.name,
        index: r.index,
        messageData:
          r.personalizedText || r.personalizedCaption
            ? {
                text: r.personalizedText || campaign.text,
                caption: r.personalizedCaption || campaign.caption,
              }
            : null,
      }));
      // Each recipient's delay is the one built for its own position, so a
      // chunk boundary changes nothing about the spacing.
      const chunkDelays = recipients.map((r) => delays[r.index] ?? 0);

      if (campaign.platform === "telegram") {
        await addTelegramCampaignBatch(
          campaignId.toString(),
          recipients,
          messageData,
          chunkDelays,
          campaign.telegramIdentity,
        );
      } else {
        await addCampaignBatch(
          campaignId.toString(),
          recipients,
          messageData,
          chunkDelays,
        );
      }
      queued += recipients.length;
    }
  } catch (error) {
    await Campaign.updateOne(
      { _id: campaignId },
      { $set: { status: "draft" } },
    ).catch((rollbackError) => {
      logger.error(
        { err: rollbackError, campaignId },
        "Failed to roll back campaign after queue handoff failure",
      );
    });
    await setAllRecipientStatuses(campaignId, "pending", ["queued"]).catch(
      () => {},
    );
    throw error;
  }

  logger.info(
    `Campaign ${campaignId} queued: ${queued} jobs, first at ${adjustedStart.toISOString()}`,
  );
  await emitWebhookEvent(WEBHOOK_EVENTS.CAMPAIGN_STARTED, {
    campaignId: String(campaignId),
    name: campaign.name,
    platform: campaign.platform,
    totalRecipients: queued,
    startsAt: adjustedStart.toISOString(),
  });
  void notify({
    type: NOTIFICATION_TYPES.CAMPAIGN_STARTED,
    title: `Campaign started: ${campaign.name}`,
    body: `${campaign.name} — ${queued} recipient(s) queued.`,
    link: "/campaign",
    data: { campaignId: String(campaignId) },
  });
  return queuedCampaign ?? campaign;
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
 * Three bounded queries — the campaign, one page of recipients, and the
 * revision counts as an aggregation — where this used to be one query that
 * returned every recipient so the DTO could slice a page out of them.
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
  if (!campaign) return null;

  const [page, counts] = await Promise.all([
    listRecipients(id, { offset: recipientOffset, limit: recipientLimit }),
    recipientRevisionCounts(campaign._id),
  ]);

  return toCampaignDetailDto(campaign, {
    recipients: page.recipients,
    recipientTotal: page.total,
    offset: recipientOffset,
    counts,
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
  // Rows in their own collection are not removed by deleting their parent, so
  // skipping this would leave every recipient of every deleted campaign behind
  // for ever.
  await deleteRecipients(campaign._id);
  return true;
}

/**
 * Update a single recipient status (called by worker after send)
 *
 * Two writes rather than one, and that is the point: the recipient's own row
 * carries the outcome, and the campaign carries only the counters. Marking
 * recipient 4,000 as sent used to rewrite a document holding all 5,000 of
 * them, so a campaign got slower with every message it delivered and every
 * delivery contended on the same document.
 *
 * The recipient write is guarded on the row not already being terminal, and
 * the counters are only incremented when that guard let the write through —
 * so a BullMQ retry cannot count one recipient twice.
 */
export async function updateRecipientStatus(
  campaignId,
  recipientIndex,
  status,
  { error, sentAt, bullmqJobId, messageKey } = {},
) {
  const recorded = await recordRecipientOutcome(
    campaignId,
    recipientIndex,
    status,
    { error, sentAt, bullmqJobId, messageKey },
  );

  if (!recorded) {
    // Already terminal — a retry, or a second worker. Report the current
    // progress without touching the counters.
    return Campaign.findById(campaignId).lean();
  }

  const campaign = await Campaign.findOneAndUpdate(
    { _id: campaignId },
    {
      $inc: {
        sentCount: status === "sent" ? 1 : 0,
        failedCount: status === "failed" ? 1 : 0,
      },
    },
    { returnDocument: "after", lean: true },
  );
  if (!campaign) return null;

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
