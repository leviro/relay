/**
 * Authoritative Campaign Counter Synchronization & Crash Recovery
 *
 * Works identically on standalone MongoDB (Docker Compose, local dev, memory
 * server) and replica sets — no multi-document transaction requirement.
 *
 * Why authoritative recount + atomic `$max` / status transition:
 * - Previously, `updateRecipientStatus` wrote `CampaignRecipient` and then
 *   `$inc`'d `Campaign.sentCount`/`failedCount`. A crash between those two
 *   writes left the recipient terminal (`sent`) while the campaign counter
 *   stayed permanently under-counted, so the campaign never reached `done`.
 * - Computing `{ sentCount, failedCount }` from the indexed `(campaignId,
 *   status)` rows in `CampaignRecipient`, applying monotonic `$max` updates,
 *   and atomically gating the `status !== "done" -> "done"` transition makes
 *   progress updates self-healing, concurrency-safe (even with concurrent
 *   Telegram workers), and ensures `CAMPAIGN_COMPLETED` fires at most once.
 */

import { NOTIFICATION_TYPES } from "../events/notificationEvents.js";
import { WEBHOOK_EVENTS } from "../events/webhookEvents.js";
import { cleanupFiles } from "../lib/fileCleanup.js";
import { createLogger } from "../lib/logger.js";
import { Campaign } from "../models/Campaign.js";
import { countRecipientOutcomes } from "./campaignRecipients.js";
import { notify } from "./notifications.js";
import { emitWebhookEvent } from "./webhooks.js";

const logger = createLogger("campaign-sync");

/**
 * Recompute campaign counters from `CampaignRecipient` and atomically finalize
 * the campaign once every recipient has reached a terminal outcome.
 *
 * @param {string|import("mongoose").Types.ObjectId} campaignId
 * @param {{lastStatus?: "sent"|"failed"|null, emitProgress?: boolean}} [options]
 * @returns {Promise<object|null>}
 */
export async function syncCampaignProgress(
  campaignId,
  { lastStatus = null, emitProgress = false } = {},
) {
  const current = await Campaign.findById(campaignId).lean();
  if (!current) return null;

  const { sentCount, failedCount } = await countRecipientOutcomes(campaignId);
  const effectiveSent = Math.max(current.sentCount ?? 0, sentCount);
  const effectiveFailed = Math.max(current.failedCount ?? 0, failedCount);
  const allDone =
    current.totalRecipients > 0 &&
    effectiveSent + effectiveFailed >= current.totalRecipients;

  if (allDone) {
    // Atomic one-shot finalization: only the single caller that moves the
    // campaign out of a non-done state cleans up media and fires webhooks.
    const finalized = await Campaign.findOneAndUpdate(
      { _id: campaignId, status: { $ne: "done" } },
      {
        $max: { sentCount: effectiveSent, failedCount: effectiveFailed },
        $set: { status: "done", completedAt: new Date() },
      },
      { returnDocument: "after", lean: true },
    );

    if (finalized) {
      if (finalized.source !== "template") cleanupFiles(finalized.mediaPaths);
      await emitWebhookEvent(WEBHOOK_EVENTS.CAMPAIGN_COMPLETED, {
        campaignId: String(campaignId),
        name: finalized.name,
        platform: finalized.platform ?? "whatsapp",
        totalRecipients: finalized.totalRecipients,
        sentCount: finalized.sentCount,
        failedCount: finalized.failedCount,
      });
      void notify({
        type: NOTIFICATION_TYPES.CAMPAIGN_COMPLETED,
        title: `Campaign finished: ${finalized.name}`,
        body:
          finalized.failedCount > 0
            ? `${finalized.name} — ${finalized.sentCount} sent, ${finalized.failedCount} failed.`
            : `${finalized.name} — all ${finalized.sentCount} message(s) sent.`,
        link: "/campaign",
        data: { campaignId: String(campaignId) },
      });
      return finalized;
    }

    // Already finalized by another worker — keep counts monotonically synced.
    return (
      (await Campaign.findOneAndUpdate(
        { _id: campaignId },
        { $max: { sentCount: effectiveSent, failedCount: effectiveFailed } },
        { returnDocument: "after", lean: true },
      )) ?? current
    );
  }

  // Monotonic `$max` guarantees out-of-order concurrent workers never regress
  // counters backwards.
  const updated =
    (await Campaign.findOneAndUpdate(
      { _id: campaignId, status: { $ne: "done" } },
      { $max: { sentCount: effectiveSent, failedCount: effectiveFailed } },
      { returnDocument: "after", lean: true },
    )) ?? (await Campaign.findById(campaignId).lean());

  if (emitProgress && lastStatus && updated) {
    await emitWebhookEvent(WEBHOOK_EVENTS.CAMPAIGN_PROGRESS, {
      campaignId: String(campaignId),
      platform: updated.platform ?? "whatsapp",
      totalRecipients: updated.totalRecipients,
      sentCount: updated.sentCount,
      failedCount: updated.failedCount,
      lastStatus,
    });
  }

  return updated;
}

/**
 * Recover any queued/running campaigns whose counters drifted or missed final
 * `done` transition due to a worker crash between recipient write and campaign
 * update. Safe and idempotent to run at worker startup.
 *
 * @returns {Promise<{checked: number, finalized: number}>}
 */
export async function reconcileActiveCampaigns() {
  const active = await Campaign.find(
    { status: { $in: ["queued", "running"] } },
    { _id: 1 },
  ).lean();
  let finalized = 0;
  for (const row of active) {
    const synced = await syncCampaignProgress(row._id);
    if (synced?.status === "done") finalized++;
  }
  if (active.length > 0) {
    logger.info(
      { checked: active.length, finalized },
      "Reconciled active campaign progress",
    );
  }
  return { checked: active.length, finalized };
}

export default { syncCampaignProgress, reconcileActiveCampaigns };
