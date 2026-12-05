import { jest } from "@jest/globals";
import { UnrecoverableError } from "bullmq";
import {
  classifyTelegramError,
  retryDelayFor,
} from "../src/lib/telegramErrors.js";
import { TelegramApiError } from "../src/services/telegramApi.js";
import {
  telegramBackoffStrategy,
  willJobRetry,
} from "../src/workers/workerHelpers.js";

describe("workerHelpers backoff and retry classification", () => {
  test("telegramBackoffStrategy honors Telegram retry_after with a safety pad", () => {
    const err = new TelegramApiError("Too Many Requests", {
      code: 429,
      retryAfter: 12,
    });
    expect(retryDelayFor(err)).toBe(12_000);
    expect(telegramBackoffStrategy(1, "telegram", err)).toBe(12_500);
  });

  test("telegramBackoffStrategy falls back to capped exponential backoff with jitter", () => {
    const err = new Error("network reset");
    const delay1 = telegramBackoffStrategy(1, "telegram", err, {
      opts: { backoff: { delay: 5_000 } },
    });
    const delay2 = telegramBackoffStrategy(2, "telegram", err, {
      opts: { backoff: { delay: 5_000 } },
    });
    expect(delay1).toBeGreaterThanOrEqual(5_000);
    expect(delay1).toBeLessThanOrEqual(6_000);
    expect(delay2).toBeGreaterThanOrEqual(10_000);
    expect(delay2).toBeLessThanOrEqual(12_000);
  });

  test("willJobRetry returns false for UnrecoverableError even on attempt 1", () => {
    const job = { attemptsMade: 1, opts: { attempts: 5 } };
    expect(willJobRetry(job, new Error("transient"))).toBe(true);
    expect(willJobRetry(job, new UnrecoverableError("bad payload"))).toBe(
      false,
    );
  });

  test("classifyTelegramError marks permanent 4xx unrecoverable while keeping 429 and 5xx retryable", () => {
    for (const code of [400, 401, 403, 404]) {
      const classified = classifyTelegramError(
        new TelegramApiError(`HTTP ${code}`, { code }),
      );
      expect(classified).toBeInstanceOf(UnrecoverableError);
    }

    const flood = new TelegramApiError("Too Many Requests", {
      code: 429,
      retryAfter: 5,
    });
    expect(classifyTelegramError(flood)).toBe(flood);

    const serverErr = new TelegramApiError("Bad Gateway", { code: 502 });
    expect(classifyTelegramError(serverErr)).toBe(serverErr);
  });
});

describe("deliveryLease atomic claim and crash-after-delivery semantics", () => {
  const loadLease = async () => {
    jest.resetModules();
    const messageDocs = new Map();
    const recipientDocs = new Map();

    const makeQueueModel = (store) => ({
      findOneAndUpdate: jest.fn(async (filter, update) => {
        const doc = store.get(filter.jobId);
        if (!doc) return null;
        const now = filter.$or?.[1]?.$or?.[1]?.claimLeaseUntil?.$lte;
        const claimableStatus = ["pending", "scheduled", "failed"].includes(
          doc.status,
        );
        const expiredProcessing =
          doc.status === "processing" &&
          (!doc.claimLeaseUntil || doc.claimLeaseUntil <= now);
        if (!claimableStatus && !expiredProcessing) return null;
        Object.assign(doc, update.$set);
        if (update.$unset?.processedAt !== undefined)
          doc.processedAt = undefined;
        return { ...doc };
      }),
      findOne: jest.fn((filter) => ({
        lean: async () => {
          const doc = store.get(filter.jobId);
          return doc ? { ...doc } : null;
        },
      })),
      updateOne: jest.fn(async (filter, update) => {
        const doc = store.get(filter.jobId);
        if (!doc) return { modifiedCount: 0 };
        if (filter.status?.$ne && doc.status === filter.status.$ne) {
          return { modifiedCount: 0 };
        }
        if (
          filter.claimAttemptId &&
          doc.claimAttemptId !== filter.claimAttemptId
        ) {
          return { modifiedCount: 0 };
        }
        if (update.$set) Object.assign(doc, update.$set);
        if (update.$unset) {
          for (const key of Object.keys(update.$unset)) {
            delete doc[key];
          }
        }
        return { modifiedCount: 1 };
      }),
    });

    const recipientModel = {
      findOneAndUpdate: jest.fn(async (filter, update) => {
        const key = `${filter.campaignId}:${filter.index}`;
        const doc = recipientDocs.get(key);
        if (!doc) return null;
        const now = filter.$or?.[1]?.claimLeaseUntil?.$lte;
        if (["sent", "failed"].includes(doc.status)) return null;
        if (doc.claimLeaseUntil && doc.claimLeaseUntil > now) return null;
        Object.assign(doc, update.$set);
        return { ...doc };
      }),
      findOne: jest.fn((filter) => ({
        lean: async () => {
          const doc = recipientDocs.get(`${filter.campaignId}:${filter.index}`);
          return doc ? { ...doc } : null;
        },
      })),
      updateOne: jest.fn(async (filter, update) => {
        const doc = recipientDocs.get(`${filter.campaignId}:${filter.index}`);
        if (!doc || doc.claimAttemptId !== filter.claimAttemptId) {
          return { modifiedCount: 0 };
        }
        if (update.$unset) {
          for (const key of Object.keys(update.$unset)) delete doc[key];
        }
        return { modifiedCount: 1 };
      }),
    };

    jest.unstable_mockModule("../src/models/MessageQueue.js", () => ({
      MessageQueue: makeQueueModel(messageDocs),
    }));
    jest.unstable_mockModule("../src/models/TelegramMessage.js", () => ({
      TelegramMessage: makeQueueModel(new Map()),
    }));
    jest.unstable_mockModule("../src/models/CampaignRecipient.js", () => ({
      CampaignRecipient: recipientModel,
    }));

    const lease = await import("../src/services/deliveryLease.js");
    return { lease, messageDocs, recipientDocs };
  };

  test("blocks a concurrent worker while a lease is active, and reclaims after expiry", async () => {
    const { lease, messageDocs } = await loadLease();
    messageDocs.set("job-1", { jobId: "job-1", status: "pending" });

    const t0 = new Date("2026-01-01T00:00:00.000Z");
    const first = await lease.claimMessageJob("job-1", "attempt-1", {
      attempts: 1,
      leaseMs: 30_000,
      now: t0,
    });
    expect(first.action).toBe("send");

    // Competing worker arrives while lease is unexpired -> retryable error.
    await expect(
      lease.claimMessageJob("job-1", "attempt-2", {
        attempts: 2,
        leaseMs: 30_000,
        now: new Date(t0.getTime() + 10_000),
      }),
    ).rejects.toBeInstanceOf(lease.DeliveryLeaseHeldError);

    // After lease expires (worker crashed before sending) -> safely reclaimed.
    const reclaimed = await lease.claimMessageJob("job-1", "attempt-3", {
      attempts: 2,
      leaseMs: 30_000,
      now: new Date(t0.getTime() + 31_000),
    });
    expect(reclaimed.action).toBe("send");
    expect(reclaimed.record.claimAttemptId).toBe("attempt-3");
  });

  test("skips replay after commitMessageDelivery (crash-after-delivery)", async () => {
    const { lease, messageDocs } = await loadLease();
    messageDocs.set("job-2", { jobId: "job-2", status: "pending" });

    const first = await lease.claimMessageJob("job-2", "attempt-1", {
      attempts: 1,
    });
    expect(first.action).toBe("send");

    await lease.commitMessageDelivery("job-2", "attempt-1", {
      key: { id: "WA-123" },
    });

    // Simulate BullMQ re-delivering the job after Redis missed the ACK.
    const replay = await lease.claimMessageJob("job-2", "attempt-2", {
      attempts: 2,
    });
    expect(replay.action).toBe("skip");
    expect(replay.status).toBe("completed");
    expect(JSON.parse(replay.record.messageKey)).toEqual({ id: "WA-123" });
  });

  test("skips a cancelled job without sending", async () => {
    const { lease, messageDocs } = await loadLease();
    messageDocs.set("job-3", { jobId: "job-3", status: "cancelled" });

    const res = await lease.claimMessageJob("job-3", "attempt-1");
    expect(res.action).toBe("skip");
    expect(res.status).toBe("cancelled");
  });

  test("releaseMessageClaim only clears the matching attempt lease", async () => {
    const { lease, messageDocs } = await loadLease();
    messageDocs.set("job-4", { jobId: "job-4", status: "pending" });

    await lease.claimMessageJob("job-4", "attempt-1");
    await lease.releaseMessageClaim("job-4", "wrong-attempt");
    expect(messageDocs.get("job-4").claimAttemptId).toBe("attempt-1");

    await lease.releaseMessageClaim("job-4", "attempt-1");
    expect(messageDocs.get("job-4").claimAttemptId).toBeUndefined();
  });

  test("campaign recipient claim prevents duplicate sends and skips sent recipients", async () => {
    const { lease, recipientDocs } = await loadLease();
    recipientDocs.set("c1:0", { campaignId: "c1", index: 0, status: "queued" });

    const t0 = new Date("2026-01-01T00:00:00.000Z");
    const first = await lease.claimCampaignRecipient("c1", 0, "a1", {
      bullmqJobId: "campaign-c1-0",
      leaseMs: 30_000,
      now: t0,
    });
    expect(first.action).toBe("send");

    await expect(
      lease.claimCampaignRecipient("c1", 0, "a2", {
        now: new Date(t0.getTime() + 5_000),
      }),
    ).rejects.toBeInstanceOf(lease.DeliveryLeaseHeldError);

    recipientDocs.set("c1:0", {
      campaignId: "c1",
      index: 0,
      status: "sent",
      messageKey: JSON.stringify({ id: "WA-C1" }),
    });
    const replay = await lease.claimCampaignRecipient("c1", 0, "a3");
    expect(replay.action).toBe("skip");
    expect(replay.status).toBe("sent");
  });
});

describe("permanent failures throw UnrecoverableError", () => {
  test("backupProcessor throws UnrecoverableError when destinationId is missing", async () => {
    jest.resetModules();
    jest.unstable_mockModule("../src/services/backups.js", () => ({
      runBackup: jest.fn(),
    }));
    const { processBackupJob } = await import(
      "../src/workers/backupProcessor.js"
    );
    await expect(processBackupJob({ data: {} })).rejects.toMatchObject({
      name: "UnrecoverableError",
      message: "A backup destination is required",
    });
  });

  test("webhook 400/404 throws UnrecoverableError and records failure immediately; 429/500 stays retryable", async () => {
    jest.resetModules();
    const requestThroughAgent = jest.fn();
    const updateOne = jest.fn().mockResolvedValue({ modifiedCount: 1 });
    const findByIdAndUpdate = jest.fn(() => ({
      lean: async () => ({ consecutiveFailures: 1 }),
    }));
    const findById = jest.fn(() => ({
      select: () => ({
        lean: async () => ({
          _id: "wh-1",
          url: "https://hooks.example.com/events",
          enabled: true,
          events: ["message.sent"],
          secret: "",
        }),
      }),
      lean: async () => ({
        _id: "wh-1",
        events: ["message.sent"],
      }),
    }));

    jest.unstable_mockModule("../src/lib/agentRequest.js", () => ({
      pinnedLookup: () => () => {},
      requestThroughAgent,
    }));
    jest.unstable_mockModule("../src/lib/ssrfGuard.js", () => ({
      MAX_RESPONSE_BYTES: 65536,
      resolvePublicDestination: jest.fn().mockResolvedValue({
        addresses: [{ address: "93.184.216.34", family: 4 }],
      }),
    }));
    jest.unstable_mockModule("../src/models/Webhook.js", () => ({
      Webhook: { findById, findByIdAndUpdate, updateOne },
    }));

    const { UnrecoverableError: FreshUnrecoverableError } = await import(
      "bullmq"
    );
    const { deliverWebhook, sendTestDelivery } = await import(
      "../src/services/webhooks.js"
    );

    const delivery = {
      webhookId: "wh-1",
      event: "message.sent",
      deliveryId: "del-1",
      occurredAt: "2026-01-01T00:00:00.000Z",
      payload: { ok: true },
    };

    // 400 Bad Request -> UnrecoverableError + records failure even on attempt 1
    requestThroughAgent.mockResolvedValueOnce({
      statusCode: 400,
      body: Buffer.from("invalid payload"),
    });
    await expect(
      deliverWebhook(delivery, { attempt: 1, lastAttempt: false }),
    ).rejects.toBeInstanceOf(FreshUnrecoverableError);
    expect(findByIdAndUpdate).toHaveBeenCalledTimes(1);

    // 429 Too Many Requests -> retryable Error, does NOT record failure yet
    findByIdAndUpdate.mockClear();
    requestThroughAgent.mockResolvedValueOnce({
      statusCode: 429,
      body: Buffer.from("slow down"),
    });
    const err429 = await deliverWebhook(delivery, {
      attempt: 1,
      lastAttempt: false,
    }).catch((e) => e);
    expect(err429).toBeInstanceOf(Error);
    expect(err429).not.toBeInstanceOf(FreshUnrecoverableError);
    expect(findByIdAndUpdate).not.toHaveBeenCalled();

    // 500 on final attempt -> retryable Error, records failure on lastAttempt
    requestThroughAgent.mockResolvedValueOnce({
      statusCode: 500,
      body: Buffer.from("boom"),
    });
    await expect(
      deliverWebhook(delivery, { attempt: 6, lastAttempt: true }),
    ).rejects.toThrow("Endpoint returned 500");
    expect(findByIdAndUpdate).toHaveBeenCalledTimes(1);

    // Manual test delivery returning 404 -> throws UnrecoverableError, does NOT trip circuit breaker
    findByIdAndUpdate.mockClear();
    requestThroughAgent.mockResolvedValueOnce({
      statusCode: 404,
      body: Buffer.from("not found"),
    });
    await expect(sendTestDelivery("wh-1")).rejects.toBeInstanceOf(
      FreshUnrecoverableError,
    );
    expect(findByIdAndUpdate).not.toHaveBeenCalled();
  });
});

describe("lease guards, heartbeat renewal, and BullMQ DelayedError deferral", () => {
  test("startLeaseHeartbeat renews periodically and stops automatically when ownership is lost", async () => {
    const { startLeaseHeartbeat } = await import("../src/lib/leaseGuards.js");
    const calls = [];
    const heartbeat = startLeaseHeartbeat(
      async () => {
        calls.push(Date.now());
        return calls.length < 2;
      },
      { intervalMs: 25 },
    );
    await new Promise((r) => setTimeout(r, 110));
    heartbeat.stop();
    expect(calls.length).toBe(2);
  });

  test("deferOnLeaseHeld moves the job to delayed and throws BullMQ DelayedError", async () => {
    jest.resetModules();
    const { DelayedError } = await import("bullmq");
    const { DeliveryLeaseHeldError } = await import(
      "../src/lib/leaseGuards.js"
    );
    const { deferOnLeaseHeld } = await import(
      "../src/workers/workerHelpers.js"
    );

    const moveToDelayed = jest.fn(async () => {});
    const err = new DeliveryLeaseHeldError(
      "job-99",
      new Date(Date.now() + 2_000),
    );
    await expect(
      deferOnLeaseHeld({ moveToDelayed }, "lock-token", err),
    ).rejects.toBeInstanceOf(DelayedError);
    expect(moveToDelayed).toHaveBeenCalledTimes(1);
    expect(moveToDelayed.mock.calls[0][1]).toBe("lock-token");
  });

  test("completedJobFilter and failedJobTransition guard active leases held by another attempt", async () => {
    const { completedJobFilter, failedJobTransition } = await import(
      "../src/lib/leaseGuards.js"
    );
    const now = new Date("2026-01-01T00:00:00.000Z");

    const cFilter = completedJobFilter("j1", { attemptId: "att-1", now });
    expect(cFilter.$or).toEqual([
      { status: "completed" },
      { claimAttemptId: "att-1" },
      { claimAttemptId: null },
      { claimLeaseUntil: null },
      { claimLeaseUntil: { $lte: now } },
    ]);

    const { filter: fFilter } = failedJobTransition(
      "j1",
      { status: "failed" },
      false,
      { attemptId: "att-1", now },
    );
    expect(fFilter.status.$nin).toEqual(["completed", "cancelled"]);
    expect(fFilter.$or).toEqual([
      { claimAttemptId: "att-1" },
      { claimAttemptId: null },
      { claimLeaseUntil: null },
      { claimLeaseUntil: { $lte: now } },
    ]);
  });
});
