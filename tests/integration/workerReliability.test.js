import fs from "node:fs";
import path from "node:path";
import { jest } from "@jest/globals";
import { DelayedError } from "bullmq";
import { clearCollections, startMongo, startRedis } from "./harness.js";

/**
 * Deterministic concurrency, lease-renewal, stale-worker, post-delivery
 * finalization, and campaign crash-recovery integration tests against a real
 * standalone MongoDB (`mongodb-memory-server`) and real Redis.
 */

const sent = [];
let sendHook = null;

const whatsappMock = {
  isConnected: () => true,
  sendTextMessage: jest.fn(async (jid, text) => {
    if (sendHook) await sendHook(jid, text);
    sent.push({ jid, text });
    return { key: { id: `WA-${sent.length}`, remoteJid: jid } };
  }),
  sendImageMessage: jest.fn(),
  sendVideoMessage: jest.fn(),
  sendAudioMessage: jest.fn(),
  sendDocumentMessage: jest.fn(),
  sendMediaAlbum: jest.fn(),
  sendMediaFromUrl: jest.fn(),
  sendPollMessage: jest.fn(),
  sendInteractiveMessage: jest.fn(),
};

jest.unstable_mockModule("../../src/services/whatsapp.js", () => whatsappMock);

let mongo;
let redis;
let redisConnection;
let config;
let MessageQueue;
let Campaign;
let CampaignRecipient;
let ChannelLink;
let TelegramMessage;
let Webhook;
let deliveryLease;
let queueService;
let campaignService;
let campaignRecipients;
let processMessageJob;
let finalizationHelpers;
let workerHelpers;
let queues;

beforeAll(async () => {
  redis = await startRedis();
  process.env.REDIS_HOST = "127.0.0.1";
  process.env.REDIS_PORT = String(redis.port);
  mongo = await startMongo();

  ({ redisConnection } = await import("../../src/config/redis.js"));
  await redisConnection.connect();
  ({ config } = await import("../../src/lib/config.js"));

  ({ MessageQueue } = await import("../../src/models/MessageQueue.js"));
  ({ Campaign } = await import("../../src/models/Campaign.js"));
  ({ CampaignRecipient } = await import(
    "../../src/models/CampaignRecipient.js"
  ));
  ({ ChannelLink } = await import("../../src/models/ChannelLink.js"));
  ({ TelegramMessage } = await import("../../src/models/TelegramMessage.js"));
  ({ Webhook } = await import("../../src/models/Webhook.js"));

  deliveryLease = await import("../../src/services/deliveryLease.js");
  queueService = await import("../../src/services/queue.js");
  campaignService = await import("../../src/services/campaign.js");
  campaignRecipients = await import("../../src/services/campaignRecipients.js");
  ({ processMessageJob } = await import(
    "../../src/workers/messageProcessor.js"
  ));
  finalizationHelpers = await import(
    "../../src/workers/finalizationHelpers.js"
  );
  workerHelpers = await import("../../src/workers/workerHelpers.js");
  queues = {
    message: await import("../../src/queues/messageQueue.js"),
    telegram: await import("../../src/queues/telegramQueue.js"),
    webhook: await import("../../src/queues/webhookQueue.js"),
  };
});

afterAll(async () => {
  await queues?.message?.closeMessageQueue().catch(() => {});
  await queues?.telegram?.closeTelegramQueue().catch(() => {});
  await queues?.webhook?.closeWebhookQueue().catch(() => {});
  if (redisConnection?.status !== "end") {
    await redisConnection?.quit().catch(() => {});
  }
  await mongo?.stop();
  await redis?.stop();
});

beforeEach(async () => {
  sent.length = 0;
  sendHook = null;
  await clearCollections();
  await queues.message.messageQueue.obliterate({ force: true });
  await queues.telegram.telegramQueue.obliterate({ force: true });
  await queues.webhook.webhookQueue.obliterate({ force: true });
});

describe("delivery lease concurrency, renewal, and stale-worker guards", () => {
  test("concurrent competing worker defers via DelayedError without disturbing active owner or duplicating send", async () => {
    await MessageQueue.create({
      jobId: "race-1",
      jid: "201000000001@s.whatsapp.net",
      type: "text",
      text: "only once",
      status: "pending",
    });

    let releaseSend;
    let sendStarted;
    const sendStartedPromise = new Promise((resolve) => {
      sendStarted = resolve;
    });
    const sendGate = new Promise((resolve) => {
      releaseSend = resolve;
    });
    sendHook = async () => {
      sendStarted();
      await sendGate;
    };

    const jobA = {
      id: "race-1",
      name: "send-text",
      attemptsMade: 0,
      data: {
        mongoJobId: "race-1",
        jid: "201000000001@s.whatsapp.net",
        text: "only once",
      },
    };
    const moveToDelayed = jest.fn().mockResolvedValue(undefined);
    const jobB = { ...jobA, moveToDelayed };

    const workerA = processMessageJob(jobA, null, null, { leaseMs: 10_000 });
    await sendStartedPromise;

    const ownerBefore = await MessageQueue.findOne({ jobId: "race-1" }).lean();
    expect(ownerBefore.status).toBe("processing");
    expect(ownerBefore.claimAttemptId).toBeTruthy();

    // Competing Worker B runs through withJobContext with a BullMQ token:
    // must defer via DelayedError and NOT burn an attempt or touch owner A.
    const wrappedB = workerHelpers.withJobContext((j) =>
      processMessageJob(j, null, null, { leaseMs: 10_000 }),
    );
    await expect(wrappedB(jobB, "bullmq-token-b")).rejects.toBeInstanceOf(
      DelayedError,
    );
    expect(moveToDelayed).toHaveBeenCalledTimes(1);

    // Even if a failed handler sees DeliveryLeaseHeldError directly, owner A's
    // lease remains intact.
    const publisher = { publish: jest.fn().mockResolvedValue(1) };
    await finalizationHelpers.handleMessageFailed(
      jobB,
      new deliveryLease.DeliveryLeaseHeldError(
        "race-1",
        ownerBefore.claimLeaseUntil,
      ),
      publisher,
    );
    expect(publisher.publish).not.toHaveBeenCalled();

    const ownerStillHeld = await MessageQueue.findOne({
      jobId: "race-1",
    }).lean();
    expect(ownerStillHeld.status).toBe("processing");
    expect(ownerStillHeld.claimAttemptId).toBe(ownerBefore.claimAttemptId);

    releaseSend();
    await workerA;

    expect(sent).toHaveLength(1);
    const done = await MessageQueue.findOne({ jobId: "race-1" }).lean();
    expect(done.status).toBe("completed");
    expect(done.deliveredAt).toBeTruthy();
    expect(done.claimAttemptId).toBeUndefined();
  });

  test("lease heartbeat renews an active lease during a long-running send past initial leaseMs", async () => {
    await MessageQueue.create({
      jobId: "long-send-1",
      jid: "201000000002@s.whatsapp.net",
      type: "text",
      text: "slow upload",
      status: "pending",
    });

    let releaseSend;
    let sendStarted;
    const started = new Promise((resolve) => {
      sendStarted = resolve;
    });
    const gate = new Promise((resolve) => {
      releaseSend = resolve;
    });
    sendHook = async () => {
      sendStarted();
      await gate;
    };

    const job = {
      id: "long-send-1",
      name: "send-text",
      attemptsMade: 0,
      data: {
        mongoJobId: "long-send-1",
        jid: "201000000002@s.whatsapp.net",
        text: "slow upload",
      },
    };

    // Short 180ms lease renewed every 60ms while send runs for 280ms.
    const inFlight = processMessageJob(job, null, null, { leaseMs: 180 });
    await started;

    const initial = await MessageQueue.findOne({ jobId: "long-send-1" }).lean();
    await new Promise((r) => setTimeout(r, 260));

    const renewed = await MessageQueue.findOne({ jobId: "long-send-1" }).lean();
    expect(renewed.claimLeaseUntil.getTime()).toBeGreaterThan(
      initial.claimLeaseUntil.getTime(),
    );

    // Competing claim past initial leaseMs STILL sees an active lease.
    await expect(
      deliveryLease.claimMessageJob("long-send-1", "competing-attempt", {
        leaseMs: 180,
      }),
    ).rejects.toBeInstanceOf(deliveryLease.DeliveryLeaseHeldError);

    releaseSend();
    await inFlight;
    expect(sent).toHaveLength(1);
  });

  test("stale worker after lease expiry cannot renew, release, fail, or complete over a new active owner", async () => {
    await MessageQueue.create({
      jobId: "stale-1",
      jid: "201000000003@s.whatsapp.net",
      type: "text",
      text: "ownership test",
      status: "pending",
    });

    // Worker A claims with an already-expired lease.
    const t0 = new Date(Date.now() - 10_000);
    await deliveryLease.claimMessageJob("stale-1", "attempt-A", {
      attempts: 1,
      leaseMs: 100,
      now: t0,
    });

    // Worker B reclaims the expired lease.
    const claimedB = await deliveryLease.claimMessageJob(
      "stale-1",
      "attempt-B",
      {
        attempts: 2,
        leaseMs: 30_000,
      },
    );
    expect(claimedB.action).toBe("send");
    expect(claimedB.record.claimAttemptId).toBe("attempt-B");

    // Stale Worker A tries every mutation — NONE may disturb Worker B.
    expect(await deliveryLease.renewMessageClaim("stale-1", "attempt-A")).toBe(
      false,
    );
    expect(
      await deliveryLease.releaseMessageClaim("stale-1", "attempt-A"),
    ).toBe(false);
    expect(
      await deliveryLease.commitMessageDelivery("stale-1", "attempt-A", {
        key: { id: "STALE-KEY" },
      }),
    ).toEqual({ committed: false });
    expect(
      await queueService.markBullJobFailed(
        "stale-1",
        new Error("stale failure"),
        1,
        true,
        { attemptId: "attempt-A" },
      ),
    ).toBeNull();
    expect(
      await queueService.markBullJobCompleted(
        "stale-1",
        { key: { id: "STALE-KEY" } },
        { attemptId: "attempt-A" },
      ),
    ).toBeNull();

    // Worker B still owns the active processing lease untouched.
    const mid = await MessageQueue.findOne({ jobId: "stale-1" }).lean();
    expect(mid.status).toBe("processing");
    expect(mid.claimAttemptId).toBe("attempt-B");

    // Worker B commits cleanly.
    const committedB = await deliveryLease.commitMessageDelivery(
      "stale-1",
      "attempt-B",
      { key: { id: "REAL-B-KEY" } },
    );
    expect(committedB).toEqual({ committed: true });
    const finalRow = await MessageQueue.findOne({ jobId: "stale-1" }).lean();
    expect(finalRow.status).toBe("completed");
    expect(JSON.parse(finalRow.messageKey)).toEqual({ id: "REAL-B-KEY" });
  });
});

describe("post-delivery finalization on crash-after-delivery replay", () => {
  test("completes recurring schedule, mirror, webhook, and pub/sub once without re-sending", async () => {
    const jid = "201000000004@s.whatsapp.net";
    const scheduleAt = new Date("2026-06-01T10:00:00.000Z");

    // Configure mirror link + webhook subscriber.
    await ChannelLink.create({
      waJid: jid,
      telegramChatId: "-100555",
      direction: "wa_to_tg",
      enabled: true,
    });
    await Webhook.create({
      name: "delivery-hook",
      url: "https://hooks.example.com/events",
      events: ["message.sent"],
      enabled: true,
    });

    // Simulate crash right after commitMessageDelivery: status=completed,
    // deliveredAt set, but mirroredAt=null and finalizedAt=null.
    await MessageQueue.create({
      jobId: "crash-replay-1",
      jid,
      type: "text",
      text: "daily check-in",
      status: "completed",
      recurrence: "daily",
      scheduleAt,
      recurrenceAnchor: scheduleAt,
      seriesId: "crash-replay-1",
      deliveredAt: new Date(),
      processedAt: new Date(),
      messageKey: JSON.stringify({ id: "WA-ORIG-1", remoteJid: jid }),
    });

    const job = {
      id: "crash-replay-1",
      name: "send-text",
      attemptsMade: 1,
      data: {
        mongoJobId: "crash-replay-1",
        jid,
        type: "text",
        text: "daily check-in",
        source: "dashboard",
      },
    };
    const publisher = { publish: jest.fn().mockResolvedValue(1) };

    // Replay #1: must NOT re-send to WhatsApp, MUST mirror, schedule next
    // recurring occurrence, emit webhook, and publish JOB_COMPLETED.
    const replayResult = await processMessageJob(job, null, publisher);
    expect(replayResult).toMatchObject({
      skipped: true,
      alreadyDelivered: true,
      finalized: false,
    });
    await finalizationHelpers.handleMessageCompleted(
      job,
      replayResult,
      publisher,
    );

    expect(sent).toHaveLength(0);
    expect(
      await MessageQueue.countDocuments({ seriesId: "crash-replay-1" }),
    ).toBe(2);
    expect(await TelegramMessage.countDocuments({ chatId: "-100555" })).toBe(1);
    expect(await queues.webhook.webhookQueue.getWaitingCount()).toBe(1);
    expect(publisher.publish).toHaveBeenCalledTimes(1);

    const finalizedDoc = await MessageQueue.findOne({
      jobId: "crash-replay-1",
    }).lean();
    expect(finalizedDoc.mirroredAt).toBeTruthy();
    expect(finalizedDoc.finalizedAt).toBeTruthy();

    // Replay #2 after finalization: ZERO duplicate sends, mirrors, webhooks, or pub/sub.
    const replayResult2 = await processMessageJob(job, null, publisher);
    expect(replayResult2).toMatchObject({
      skipped: true,
      alreadyDelivered: true,
      finalized: true,
    });
    await finalizationHelpers.handleMessageCompleted(
      job,
      replayResult2,
      publisher,
    );

    expect(sent).toHaveLength(0);
    expect(
      await MessageQueue.countDocuments({ seriesId: "crash-replay-1" }),
    ).toBe(2);
    expect(await TelegramMessage.countDocuments({ chatId: "-100555" })).toBe(1);
    expect(await queues.webhook.webhookQueue.getWaitingCount()).toBe(1);
    expect(publisher.publish).toHaveBeenCalledTimes(1);
  });

  test("cleans up non-recurring upload media on crash-after-delivery replay", async () => {
    fs.mkdirSync(config.uploadsDir, { recursive: true });
    const tempFile = path.join(config.uploadsDir, "crash-cleanup-test.txt");
    fs.writeFileSync(tempFile, "hello");

    await MessageQueue.create({
      jobId: "crash-media-1",
      jid: "201000000005@s.whatsapp.net",
      type: "document",
      mediaPath: tempFile,
      status: "completed",
      deliveredAt: new Date(),
      processedAt: new Date(),
      mirroredAt: new Date(),
    });

    const job = {
      id: "crash-media-1",
      name: "send-media",
      attemptsMade: 1,
      data: {
        mongoJobId: "crash-media-1",
        jid: "201000000005@s.whatsapp.net",
        type: "document",
        mediaPath: tempFile,
      },
    };
    const publisher = { publish: jest.fn().mockResolvedValue(1) };

    const res = await processMessageJob(job, null, publisher);
    await finalizationHelpers.handleMessageCompleted(job, res, publisher);

    expect(sent).toHaveLength(0);
    expect(fs.existsSync(tempFile)).toBe(false);
  });
});

describe("campaign counter consistency and standalone MongoDB crash recovery", () => {
  test("heals counters when worker crashes between recipient write and campaign update", async () => {
    const campaign = await Campaign.create({
      name: "Crash Recovery Campaign",
      messageType: "text",
      text: "hi",
      status: "running",
      totalRecipients: 2,
      sentCount: 0,
      failedCount: 0,
    });
    await CampaignRecipient.insertMany([
      {
        campaignId: campaign._id,
        index: 0,
        jid: "201000000010@s.whatsapp.net",
        status: "queued",
      },
      {
        campaignId: campaign._id,
        index: 1,
        jid: "201000000011@s.whatsapp.net",
        status: "queued",
      },
    ]);

    // Simulate crash right after recipient 0 became `sent` before Campaign updated.
    const recorded = await campaignRecipients.recordRecipientOutcome(
      campaign._id,
      0,
      "sent",
      { sentAt: new Date(), messageKey: JSON.stringify({ id: "C0" }) },
    );
    expect(recorded).toBe(true);
    expect((await Campaign.findById(campaign._id).lean()).sentCount).toBe(0);

    // Replaying recipient 0 skips re-sending AND reconciles Campaign.sentCount to 1.
    const replayJob = {
      id: `campaign-${campaign._id}-0`,
      name: "campaign-batch",
      attemptsMade: 1,
      opts: { attempts: 3 },
      data: {
        campaignId: String(campaign._id),
        recipientIndex: 0,
        jid: "201000000010@s.whatsapp.net",
        messageType: "text",
        text: "hi",
      },
    };
    const res = await processMessageJob(replayJob, null, null);
    expect(res).toMatchObject({ skipped: true, status: "sent" });
    expect(sent).toHaveLength(0);

    const healed = await Campaign.findById(campaign._id).lean();
    expect(healed.sentCount).toBe(1);
    expect(healed.status).toBe("running");
  });

  test("concurrent final recipients emit CAMPAIGN_COMPLETED exactly once, and reconcileActiveCampaigns recovers stalled campaigns", async () => {
    await Webhook.create({
      name: "campaign-hook",
      url: "https://hooks.example.com/campaigns",
      events: ["campaign.completed"],
      enabled: true,
    });

    const campaign = await Campaign.create({
      name: "Concurrent Finish",
      messageType: "text",
      text: "hi",
      status: "running",
      totalRecipients: 2,
      sentCount: 0,
      failedCount: 0,
    });
    await CampaignRecipient.insertMany([
      {
        campaignId: campaign._id,
        index: 0,
        jid: "201000000020@s.whatsapp.net",
        status: "queued",
      },
      {
        campaignId: campaign._id,
        index: 1,
        jid: "201000000021@s.whatsapp.net",
        status: "queued",
      },
    ]);

    await Promise.all([
      campaignService.updateRecipientStatus(campaign._id, 0, "sent", {
        sentAt: new Date(),
      }),
      campaignService.updateRecipientStatus(campaign._id, 1, "sent", {
        sentAt: new Date(),
      }),
    ]);

    const done = await Campaign.findById(campaign._id).lean();
    expect(done.status).toBe("done");
    expect(done.sentCount).toBe(2);
    expect(done.completedAt).toBeTruthy();
    expect(await queues.webhook.webhookQueue.getWaitingCount()).toBe(1);

    // Startup reconciliation recovers a campaign whose recipients finished
    // before the process died (leaving Campaign.status="running", sentCount=0).
    await queues.webhook.webhookQueue.obliterate({ force: true });
    const stalled = await Campaign.create({
      name: "Crashed Before Done",
      messageType: "text",
      text: "hi",
      status: "running",
      totalRecipients: 2,
      sentCount: 0,
      failedCount: 0,
    });
    await CampaignRecipient.insertMany([
      {
        campaignId: stalled._id,
        index: 0,
        jid: "201000000030@s.whatsapp.net",
        status: "sent",
        sentAt: new Date(),
      },
      {
        campaignId: stalled._id,
        index: 1,
        jid: "201000000031@s.whatsapp.net",
        status: "failed",
        error: "rejected",
      },
    ]);

    const summary = await campaignService.reconcileActiveCampaigns();
    expect(summary).toEqual({ checked: 1, finalized: 1 });

    const recovered = await Campaign.findById(stalled._id).lean();
    expect(recovered.status).toBe("done");
    expect(recovered.sentCount).toBe(1);
    expect(recovered.failedCount).toBe(1);
    expect(await queues.webhook.webhookQueue.getWaitingCount()).toBe(1);
  });
});
