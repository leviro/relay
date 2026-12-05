import { jest } from "@jest/globals";

/**
 * Queueing a campaign.
 *
 * The old fan-out built one array of every recipient, mapped it into a second
 * array of job descriptors, and handed all of them to a single `addBulk` — on
 * top of a campaign document that already held every recipient. These tests
 * hold the two properties that replaced it: the work is chunked, and a
 * recipient's delay is still the one computed for its own position, so a chunk
 * boundary changes nothing about the spacing WhatsApp sees.
 */

const RECIPIENT_CHUNK = 500;
const TOTAL = 1200;

const campaignDoc = {
  _id: "c1",
  status: "draft",
  platform: "whatsapp",
  messageType: "text",
  text: "hello",
  caption: null,
  mediaPaths: [],
  ptt: false,
  delayMinSeconds: 3,
  delayMaxSeconds: 8,
  totalRecipients: TOTAL,
  name: "Launch",
  scheduledStartTime: null,
};

const updateOne = jest.fn(async () => ({ modifiedCount: 1 }));
/**
 * The status write is a `findOneAndUpdate`, because its result is what the
 * endpoints render — the pre-update document made `POST /campaigns/{id}/queue`
 * answer `status: "draft"` for a campaign it had just queued. The double has
 * to answer with a document for the same reason the real one does.
 */
const findOneAndUpdate = jest.fn(() => ({
  lean: async () => ({ ...campaignDoc, status: "queued" }),
}));
const addCampaignBatch = jest.fn(async (_id, recipients) => recipients);
const addTelegramCampaignBatch = jest.fn(async () => []);
const setAllRecipientStatuses = jest.fn(async () => TOTAL);

jest.unstable_mockModule("../src/models/Campaign.js", () => ({
  Campaign: {
    findById: jest.fn(() => ({ lean: async () => ({ ...campaignDoc }) })),
    updateOne,
    findOne: jest.fn(() => ({ lean: async () => null })),
    findOneAndUpdate,
    create: jest.fn(),
    deleteOne: jest.fn(),
  },
}));
jest.unstable_mockModule("../src/models/Label.js", () => ({ Label: {} }));
jest.unstable_mockModule("../src/models/Settings.js", () => ({
  getSettings: jest.fn(async () => null),
}));
jest.unstable_mockModule("../src/queues/messageQueue.js", () => ({
  addCampaignBatch,
}));
jest.unstable_mockModule("../src/queues/telegramQueue.js", () => ({
  addTelegramCampaignBatch,
}));
jest.unstable_mockModule("../src/services/notifications.js", () => ({
  notify: jest.fn(async () => null),
}));
jest.unstable_mockModule("../src/services/webhooks.js", () => ({
  emitWebhookEvent: jest.fn(async () => 0),
}));
jest.unstable_mockModule("../src/services/recipientDirectory.js", () => ({
  getRecipientNameMap: jest.fn(async () => new Map()),
  recipientPhone: (jid) => String(jid).split("@")[0],
}));
jest.unstable_mockModule("../src/lib/fileCleanup.js", () => ({
  cleanupFiles: jest.fn(),
  cleanupFile: jest.fn(),
}));
jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  }),
}));
jest.unstable_mockModule("../src/services/campaignRecipients.js", () => ({
  RECIPIENT_CHUNK,
  UNSENT_STATUSES: ["pending", "queued"],
  setAllRecipientStatuses,
  insertRecipients: jest.fn(async () => TOTAL),
  listRecipients: jest.fn(async () => ({ recipients: [], total: 0 })),
  recipientRevisionCounts: jest.fn(async () => ({})),
  recordRecipientOutcome: jest.fn(async () => true),
  countRecipientOutcomes: jest.fn(async () => ({ sent: 0, failed: 0 })),
  deleteRecipients: jest.fn(async () => {}),
  async *eachRecipientChunk() {
    for (let start = 0; start < TOTAL; start += RECIPIENT_CHUNK) {
      yield Array.from(
        { length: Math.min(RECIPIENT_CHUNK, TOTAL - start) },
        (_, offset) => ({
          index: start + offset,
          jid: `${start + offset}@s.whatsapp.net`,
          name: null,
        }),
      );
    }
  },
}));

const { queueCampaign } = await import("../src/services/campaign.js");

beforeEach(() => {
  jest.clearAllMocks();
});

test("fans out in chunks rather than one call per campaign", async () => {
  await queueCampaign("c1");

  expect(addCampaignBatch).toHaveBeenCalledTimes(
    Math.ceil(TOTAL / RECIPIENT_CHUNK),
  );
  const sizes = addCampaignBatch.mock.calls.map(
    ([, recipients]) => recipients.length,
  );
  expect(sizes).toEqual([500, 500, 200]);
  for (const size of sizes) expect(size).toBeLessThanOrEqual(RECIPIENT_CHUNK);
});

test("every recipient is queued exactly once, in order", async () => {
  await queueCampaign("c1");

  const indices = addCampaignBatch.mock.calls.flatMap(([, recipients]) =>
    recipients.map((r) => r.index),
  );
  expect(indices).toHaveLength(TOTAL);
  expect(indices).toEqual(Array.from({ length: TOTAL }, (_, i) => i));
});

test("a chunk boundary does not reset the spacing", async () => {
  // Each delay is keyed to the recipient's own position, so the first job of
  // chunk two waits longer than the last job of chunk one — as it would have
  // if the whole campaign went out in a single call.
  await queueCampaign("c1");

  const delays = addCampaignBatch.mock.calls.flatMap(
    ([, , , chunkDelays]) => chunkDelays,
  );
  expect(delays).toHaveLength(TOTAL);
  for (let i = 1; i < delays.length; i++) {
    expect(delays[i]).toBeGreaterThanOrEqual(delays[i - 1]);
  }
  expect(delays[RECIPIENT_CHUNK]).toBeGreaterThan(delays[RECIPIENT_CHUNK - 1]);
});

test("what comes back is the campaign as it now is, not as it was", async () => {
  // Regression. The status write used to be a bare `updateOne` and this
  // returned the document read before it, so every endpoint that renders the
  // result — `POST /campaign/:id/queue` and `POST /v1/campaigns/{id}/queue`
  // both do — reported `draft` for a campaign it had just queued. An
  // integration polling the DTO it was handed reads that as "nothing
  // happened".
  const result = await queueCampaign("c1");
  expect(result.status).toBe("queued");
});

test("a handoff failure puts the campaign back where the operator can retry", async () => {
  // The job ids are deterministic, so re-queueing adds only what is missing —
  // which is why rolling back to `draft` is the right answer rather than
  // leaving it stuck mid-queue.
  addCampaignBatch.mockRejectedValueOnce(new Error("Redis is unreachable"));

  await expect(queueCampaign("c1")).rejects.toThrow("Redis is unreachable");
  expect(updateOne).toHaveBeenCalledWith(
    { _id: "c1" },
    { $set: { status: "draft" } },
  );
  expect(setAllRecipientStatuses).toHaveBeenCalledWith("c1", "pending", [
    "queued",
  ]);
});

test("a campaign that is not a draft is refused before anything is queued", async () => {
  const { Campaign } = await import("../src/models/Campaign.js");
  Campaign.findById.mockReturnValueOnce({
    lean: async () => ({ ...campaignDoc, status: "running" }),
  });

  await expect(queueCampaign("c1")).rejects.toThrow("already running");
  expect(addCampaignBatch).not.toHaveBeenCalled();
});
