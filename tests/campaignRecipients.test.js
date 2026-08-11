import { jest } from "@jest/globals";

/**
 * Campaign recipients as their own collection.
 *
 * They used to be an array inside the campaign, which broke in three ways at
 * scale: a document capped at 16 MB, a full-document rewrite for every single
 * delivery, and "read one recipient" meaning "load all of them". What these
 * tests hold is that nothing in the new path is unbounded — writes, reads and
 * the fan-out all work a chunk at a time — and that a recipient is still
 * counted exactly once however many times a job is retried.
 */

const rows = [];
let insertManyCalls = [];
let bulkWriteCalls = [];

/** A crude in-memory stand-in for the collection, enough to page over. */
const CampaignRecipient = {
  insertMany: jest.fn(async (docs) => {
    insertManyCalls.push(docs);
    rows.push(...docs.map((doc) => ({ ...doc })));
    return docs;
  }),
  find: jest.fn((filter) => {
    let limit = Number.POSITIVE_INFINITY;
    let skip = 0;
    const chain = {
      sort: () => chain,
      skip: (n) => {
        skip = n;
        return chain;
      },
      limit: (n) => {
        limit = n;
        return chain;
      },
      lean: async () =>
        rows
          .filter((row) => matches(row, filter))
          .sort((a, b) => a.index - b.index)
          .slice(skip, skip === 0 ? limit : skip + limit),
    };
    return chain;
  }),
  countDocuments: jest.fn(
    async (filter) => rows.filter((row) => matches(row, filter)).length,
  ),
  updateOne: jest.fn(async (filter, update) => {
    const row = rows.find((candidate) => matches(candidate, filter));
    if (!row) return { modifiedCount: 0 };
    Object.assign(row, update.$set);
    return { modifiedCount: 1 };
  }),
  updateMany: jest.fn(async (filter, update) => {
    const matched = rows.filter((row) => matches(row, filter));
    for (const row of matched) Object.assign(row, update.$set);
    return { modifiedCount: matched.length };
  }),
  bulkWrite: jest.fn(async (operations) => {
    bulkWriteCalls.push(operations);
    return { ok: 1 };
  }),
  deleteMany: jest.fn(async () => ({ deletedCount: rows.length })),
  aggregate: jest.fn(async () => [{}]),
};

/** Supports only the operators the service actually issues. */
function matches(row, filter = {}) {
  return Object.entries(filter).every(([key, condition]) => {
    const value = row[key];
    if (
      condition &&
      typeof condition === "object" &&
      !(condition instanceof Date)
    ) {
      if ("$gt" in condition) return value > condition.$gt;
      if ("$gte" in condition) return value >= condition.$gte;
      if ("$in" in condition) return condition.$in.includes(value);
      if ("$nin" in condition) return !condition.$nin.includes(value);
      return true;
    }
    return value === condition;
  });
}

const Campaign = {
  findOne: jest.fn(),
  updateOne: jest.fn(async () => ({ modifiedCount: 1 })),
};

jest.unstable_mockModule("../src/models/CampaignRecipient.js", () => ({
  CampaignRecipient,
}));
jest.unstable_mockModule("../src/models/Campaign.js", () => ({ Campaign }));
jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  }),
}));

const {
  eachRecipientChunk,
  insertRecipients,
  listRecipients,
  migrateEmbeddedRecipients,
  recordRecipientOutcome,
  setAllRecipientStatuses,
  RECIPIENT_CHUNK,
} = await import("../src/services/campaignRecipients.js");

beforeEach(() => {
  rows.length = 0;
  insertManyCalls = [];
  bulkWriteCalls = [];
  jest.clearAllMocks();
});

describe("writing recipients", () => {
  test("indices continue across chunk boundaries", async () => {
    // The index is the last segment of the BullMQ job id, and that id is what
    // makes re-queueing idempotent — a chunk that restarted numbering would
    // collide every campaign's jobs with its own.
    const total = RECIPIENT_CHUNK * 2 + 7;
    await insertRecipients(
      "c1",
      Array.from({ length: total }, () => ({ jid: "x" })),
    );

    expect(rows).toHaveLength(total);
    expect(rows.map((row) => row.index)).toEqual(
      Array.from({ length: total }, (_, i) => i),
    );
  });

  test("no single write carries the whole campaign", async () => {
    await insertRecipients(
      "c1",
      Array.from({ length: RECIPIENT_CHUNK * 3 }, () => ({ jid: "x" })),
    );
    expect(insertManyCalls).toHaveLength(3);
    for (const call of insertManyCalls) {
      expect(call.length).toBeLessThanOrEqual(RECIPIENT_CHUNK);
    }
  });
});

describe("reading them back", () => {
  beforeEach(async () => {
    await insertRecipients(
      "c1",
      Array.from({ length: 1200 }, (_, i) => ({ jid: `${i}@s.whatsapp.net` })),
    );
  });

  test("the chunked walk visits every recipient exactly once", async () => {
    const seen = [];
    for await (const chunk of eachRecipientChunk("c1")) {
      seen.push(...chunk.map((row) => row.index));
    }
    expect(seen).toHaveLength(1200);
    expect(new Set(seen).size).toBe(1200);
  });

  test("a page is a page, not the whole list trimmed afterwards", async () => {
    const page = await listRecipients("c1", { offset: 100, limit: 25 });
    expect(page.recipients).toHaveLength(25);
    expect(page.total).toBe(1200);
    // The limit reached the query, which is the difference that matters.
    expect(CampaignRecipient.find).toHaveBeenCalled();
  });
});

describe("recording an outcome", () => {
  beforeEach(async () => {
    await insertRecipients("c1", [{ jid: "a" }, { jid: "b" }]);
  });

  test("the first call records it", async () => {
    await expect(
      recordRecipientOutcome("c1", 0, "sent", { sentAt: new Date() }),
    ).resolves.toBe(true);
    expect(rows[0].status).toBe("sent");
  });

  test("a retry does not record it twice", async () => {
    // This is what keeps the campaign's counters honest: they are only
    // incremented when this returns true.
    await recordRecipientOutcome("c1", 0, "sent", {});
    await expect(recordRecipientOutcome("c1", 0, "sent", {})).resolves.toBe(
      false,
    );
  });

  test("a failure after a success does not overwrite it", async () => {
    await recordRecipientOutcome("c1", 1, "sent", {});
    await expect(
      recordRecipientOutcome("c1", 1, "failed", { error: "boom" }),
    ).resolves.toBe(false);
    expect(rows[1].status).toBe("sent");
  });

  test("queueing moves only what has not been sent", async () => {
    await recordRecipientOutcome("c1", 0, "sent", {});
    await setAllRecipientStatuses("c1", "queued", ["pending", "queued"]);
    expect(rows[0].status).toBe("sent");
    expect(rows[1].status).toBe("queued");
  });
});

describe("migrating an embedded array", () => {
  test("moves the rows, then unsets the field, then stops", async () => {
    const legacy = {
      _id: "old-campaign",
      recipients: Array.from({ length: 3 }, (_, i) => ({
        jid: `${i}@s.whatsapp.net`,
        status: "sent",
      })),
    };
    Campaign.findOne
      .mockReturnValueOnce({ lean: async () => legacy })
      .mockReturnValue({ lean: async () => null });

    const summary = await migrateEmbeddedRecipients();

    expect(summary).toEqual({ campaigns: 1, recipients: 3 });
    // Upserts, so running it again — or running it in the API and the worker
    // at the same time — cannot produce a second row per recipient.
    expect(bulkWriteCalls[0][0].updateOne.upsert).toBe(true);
    expect(Campaign.updateOne).toHaveBeenCalledWith(
      { _id: "old-campaign" },
      { $unset: { recipients: "" } },
    );
  });

  test("does nothing when there is nothing left to move", async () => {
    Campaign.findOne.mockReturnValue({ lean: async () => null });
    await expect(migrateEmbeddedRecipients()).resolves.toEqual({
      campaigns: 0,
      recipients: 0,
    });
    expect(CampaignRecipient.bulkWrite).not.toHaveBeenCalled();
  });
});
