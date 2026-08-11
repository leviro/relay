import { Campaign } from "../../src/models/Campaign.js";
import { CampaignRecipient } from "../../src/models/CampaignRecipient.js";
import {
  eachRecipientChunk,
  insertRecipients,
  listRecipients,
  migrateEmbeddedRecipients,
  recipientRevisionCounts,
  recordRecipientOutcome,
  setAllRecipientStatuses,
} from "../../src/services/campaignRecipients.js";
import { clearCollections, ensureIndexes, startMongo } from "./harness.js";

/**
 * Campaign recipients against a real MongoDB.
 *
 * The unit tests for this module run against a hand-written stand-in, which
 * proves the service calls the driver the way it means to and cannot prove the
 * driver agrees. Three things here only exist in the real thing: the unique
 * index that makes a retried insert safe, the `$facet` aggregation whose shape
 * a fake would simply have been written to match, and the guarded update whose
 * whole purpose is what MongoDB does when two writers race.
 */

let mongo;

beforeAll(async () => {
  mongo = await startMongo();
  await ensureIndexes(Campaign, CampaignRecipient);
});

afterAll(async () => {
  await mongo?.stop();
});

beforeEach(clearCollections);

/** @param {object} [fields] */
async function makeCampaign(fields = {}) {
  return Campaign.create({
    name: "Launch",
    totalRecipients: 0,
    status: "draft",
    ...fields,
  });
}

describe("the unique index is what makes a retry safe", () => {
  test("two recipients cannot share an index within one campaign", async () => {
    const campaign = await makeCampaign();
    await CampaignRecipient.create({
      campaignId: campaign._id,
      index: 0,
      jid: "1@s.whatsapp.net",
    });

    await expect(
      CampaignRecipient.create({
        campaignId: campaign._id,
        index: 0,
        jid: "2@s.whatsapp.net",
      }),
    ).rejects.toThrow(/duplicate key/i);
  });

  test("but two campaigns may both have an index 0", async () => {
    const [first, second] = await Promise.all([
      makeCampaign(),
      makeCampaign({ name: "Second" }),
    ]);
    await insertRecipients(first._id, [{ jid: "a@s.whatsapp.net" }]);
    await insertRecipients(second._id, [{ jid: "b@s.whatsapp.net" }]);

    await expect(CampaignRecipient.countDocuments({})).resolves.toBe(2);
  });

  test("re-inserting the same recipients does not duplicate them", async () => {
    // `insertMany({ordered: false})` is what a retried campaign creation runs
    // into, and the index is what makes it survivable.
    const campaign = await makeCampaign();
    const recipients = [
      { jid: "a@s.whatsapp.net" },
      { jid: "b@s.whatsapp.net" },
    ];
    await insertRecipients(campaign._id, recipients);
    await insertRecipients(campaign._id, recipients).catch(() => {});

    await expect(
      CampaignRecipient.countDocuments({ campaignId: campaign._id }),
    ).resolves.toBe(2);
  });
});

describe("walking a large campaign", () => {
  test("every recipient is visited exactly once across chunk boundaries", async () => {
    const campaign = await makeCampaign();
    const total = 1_200;
    await insertRecipients(
      campaign._id,
      Array.from({ length: total }, (_, i) => ({
        jid: `2010000${String(i).padStart(4, "0")}@s.whatsapp.net`,
      })),
    );

    const seen = [];
    for await (const chunk of eachRecipientChunk(campaign._id)) {
      seen.push(...chunk.map((row) => row.index));
    }

    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
    // In order, because the fan-out's delays are keyed to the position.
    expect(seen).toEqual(Array.from({ length: total }, (_, i) => i));
  });

  test("rows written during the walk do not shift the window", async () => {
    // Keyset paging on `index` rather than `skip` is what makes this true; an
    // offset would skip or repeat a row.
    const campaign = await makeCampaign();
    await insertRecipients(
      campaign._id,
      Array.from({ length: 600 }, (_, i) => ({ jid: `${i}@s.whatsapp.net` })),
    );

    const seen = [];
    for await (const chunk of eachRecipientChunk(campaign._id, {}, 100)) {
      seen.push(...chunk.map((row) => row.index));
      if (seen.length === 100) {
        // A concurrent write, mid-walk.
        await CampaignRecipient.updateMany(
          { campaignId: campaign._id, index: { $lt: 50 } },
          { $set: { status: "sent" } },
        );
      }
    }

    expect(new Set(seen).size).toBe(600);
  });

  test("a page is one query's worth, not the list trimmed afterwards", async () => {
    const campaign = await makeCampaign();
    await insertRecipients(
      campaign._id,
      Array.from({ length: 300 }, (_, i) => ({ jid: `${i}@s.whatsapp.net` })),
    );

    const page = await listRecipients(campaign._id, { offset: 250, limit: 25 });
    expect(page.recipients).toHaveLength(25);
    expect(page.total).toBe(300);
    expect(page.recipients[0].index).toBe(250);
  });
});

describe("recording an outcome exactly once", () => {
  test("concurrent writers cannot both win", async () => {
    // The whole point of the guarded update. If both returned true the
    // campaign's counters would be incremented twice for one recipient, and a
    // BullMQ retry is exactly this race.
    const campaign = await makeCampaign();
    await insertRecipients(campaign._id, [{ jid: "a@s.whatsapp.net" }]);

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        recordRecipientOutcome(campaign._id, 0, "sent", { sentAt: new Date() }),
      ),
    );

    expect(results.filter(Boolean)).toHaveLength(1);
    const row = await CampaignRecipient.findOne({ campaignId: campaign._id });
    expect(row.status).toBe("sent");
  });

  test("a later failure does not overwrite a delivered message", async () => {
    const campaign = await makeCampaign();
    await insertRecipients(campaign._id, [{ jid: "a@s.whatsapp.net" }]);

    await recordRecipientOutcome(campaign._id, 0, "sent", {
      messageKey: '{"id":"ABC"}',
    });
    await expect(
      recordRecipientOutcome(campaign._id, 0, "failed", { error: "boom" }),
    ).resolves.toBe(false);

    const row = await CampaignRecipient.findOne({ campaignId: campaign._id });
    expect(row.status).toBe("sent");
    expect(row.messageKey).toBe('{"id":"ABC"}');
  });

  test("queueing skips what has already been sent", async () => {
    const campaign = await makeCampaign();
    await insertRecipients(campaign._id, [
      { jid: "a@s.whatsapp.net" },
      { jid: "b@s.whatsapp.net" },
    ]);
    await recordRecipientOutcome(campaign._id, 0, "sent", {});

    await setAllRecipientStatuses(campaign._id, "queued", [
      "pending",
      "queued",
    ]);

    const rows = await CampaignRecipient.find({
      campaignId: campaign._id,
    }).sort({ index: 1 });
    expect(rows.map((row) => row.status)).toEqual(["sent", "queued"]);
  });
});

describe("the revision counts aggregation", () => {
  test("counts each window over the whole campaign", async () => {
    const campaign = await makeCampaign();
    const now = Date.now();
    await insertRecipients(campaign._id, [
      // Delivered a minute ago: inside both windows.
      {
        jid: "a@s.whatsapp.net",
        status: "sent",
        sentAt: new Date(now - 60_000),
        messageKey: '{"id":"A"}',
      },
      // Delivered an hour ago: too late to edit, still recallable.
      {
        jid: "b@s.whatsapp.net",
        status: "sent",
        sentAt: new Date(now - 60 * 60_000),
        messageKey: '{"id":"B"}',
      },
      // Delivered but already recalled: neither.
      {
        jid: "c@s.whatsapp.net",
        status: "sent",
        sentAt: new Date(now - 60_000),
        messageKey: '{"id":"C"}',
        revokedAt: new Date(),
      },
      // Delivered with no key: WhatsApp cannot address it, so neither.
      { jid: "d@s.whatsapp.net", status: "sent", sentAt: new Date(now) },
      // Not sent yet.
      { jid: "e@s.whatsapp.net", status: "queued" },
    ]);

    await expect(recipientRevisionCounts(campaign._id)).resolves.toEqual({
      editable: 1,
      revocable: 2,
      pending: 1,
    });
  });

  test("an empty campaign counts zero rather than throwing", async () => {
    const campaign = await makeCampaign();
    await expect(recipientRevisionCounts(campaign._id)).resolves.toEqual({
      editable: 0,
      revocable: 0,
      pending: 0,
    });
  });
});

describe("migrating an embedded array", () => {
  test("moves the rows, unsets the field, and is safe to run twice", async () => {
    const campaign = await makeCampaign({ totalRecipients: 3 });
    // Written the way an older version of this app would have.
    await Campaign.collection.updateOne(
      { _id: campaign._id },
      {
        $set: {
          recipients: [
            { jid: "a@s.whatsapp.net", status: "sent" },
            { jid: "b@s.whatsapp.net", status: "failed", error: "nope" },
            { jid: "c@s.whatsapp.net", status: "pending" },
          ],
        },
      },
    );

    await expect(migrateEmbeddedRecipients()).resolves.toEqual({
      campaigns: 1,
      recipients: 3,
    });

    const rows = await CampaignRecipient.find({
      campaignId: campaign._id,
    }).sort({ index: 1 });
    expect(rows.map((row) => row.jid)).toEqual([
      "a@s.whatsapp.net",
      "b@s.whatsapp.net",
      "c@s.whatsapp.net",
    ]);
    expect(rows[1].error).toBe("nope");

    const raw = await Campaign.collection.findOne({ _id: campaign._id });
    expect(raw.recipients).toBeUndefined();

    // Idempotent: the API and the worker both run this at start-up.
    await expect(migrateEmbeddedRecipients()).resolves.toEqual({
      campaigns: 0,
      recipients: 0,
    });
    await expect(
      CampaignRecipient.countDocuments({ campaignId: campaign._id }),
    ).resolves.toBe(3);
  });
});
