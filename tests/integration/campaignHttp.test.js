import { Campaign } from "../../src/models/Campaign.js";
import { CampaignRecipient } from "../../src/models/CampaignRecipient.js";
import { Settings } from "../../src/models/Settings.js";
import { clearCollections, ensureIndexes, startRedis } from "./harness.js";
import { browser, createAdmin, login, startHttpApp } from "./httpHarness.js";

/**
 * A campaign from the HTTP request to the jobs in BullMQ.
 *
 * The highest-consequence path in the app: one accepted request sends to
 * thousands of people, and there is no recall for the ones already delivered.
 * Everything here runs against the real controller, the real service, a real
 * MongoDB and a real Redis — only WhatsApp itself is absent, because a queued
 * job is the boundary and nothing in this file drains the queue.
 *
 * Three properties are worth this much machinery:
 *
 * 1. **A refused campaign leaves nothing behind.** Every validation failure in
 *    `handleCreateCampaign` deletes the uploaded media and must not write a
 *    campaign, because a draft the operator did not intend is one click from
 *    being sent.
 * 2. **The fan-out is one job per recipient, with the id the retry logic
 *    depends on.** `campaign-<id>-<index>` is what makes re-queueing
 *    idempotent, and it is the reason the recipient's `index` survived the
 *    move out of the campaign document.
 * 3. **The working-hours refusal is a 200 with `success: false`.** It is a
 *    question, not an error — the operator has to choose between adjusting and
 *    bypassing — and a client that treated it as a failure would silently
 *    never send.
 */

let http;
let redis;
let agent;
let queues;
let redisConnection;

beforeAll(async () => {
  // Redis first, and the environment pointed at it *before* anything imports
  // `config/redis.js` — the connection is a module-level singleton, so an
  // import beforehand binds it to localhost:6379 and the fan-out assertions
  // would be measuring nothing.
  redis = await startRedis();
  process.env.REDIS_HOST = "127.0.0.1";
  process.env.REDIS_PORT = String(redis.port);

  http = await startHttpApp();
  await ensureIndexes(Campaign, CampaignRecipient);

  ({ redisConnection } = await import("../../src/config/redis.js"));
  // `createApp()` has already pulled in the queue modules, which touch the
  // shared client — so unlike the queue suite this one may find it connected
  // and must not call `connect()` a second time (ioredis throws). Under
  // `NODE_ENV=test` the client is lazy, so "wait" is still the right thing
  // when nothing has woken it yet.
  if (redisConnection.status === "wait") await redisConnection.connect();
  queues = await import("../../src/queues/messageQueue.js");
}, 120_000);

afterAll(async () => {
  await queues?.closeMessageQueue().catch(() => {});
  await redisConnection?.quit().catch(() => {});
  await http?.stop();
  await redis?.stop();
});

beforeEach(async () => {
  await clearCollections();
  await queues.messageQueue.obliterate({ force: true });
  agent = http.newAgent();
  await login(agent, await createAdmin());
});

const RECIPIENTS = [
  { jid: "201000000001@s.whatsapp.net", name: "Sara" },
  { jid: "201000000002@s.whatsapp.net", name: "Omar" },
  { jid: "201000000003@s.whatsapp.net", name: "Nour" },
];

/** Create a campaign over HTTP and return the response. */
async function createOverHttp(overrides = {}) {
  const send = await browser(agent);
  return send("post", "/api/campaign").send({
    name: "Autumn promo",
    text: "Hello everyone",
    recipients: RECIPIENTS,
    ...overrides,
  });
}

/** Every queued job for a campaign, by BullMQ job id. */
async function queuedJobIds() {
  const jobs = await queues.messageQueue.getJobs([
    "waiting",
    "delayed",
    "active",
  ]);
  return jobs.map((job) => job.id).sort();
}

describe("creating a campaign", () => {
  test("a complete request writes the campaign and its recipients", async () => {
    const res = await createOverHttp();
    expect(res.status).toBe(200);

    const id = res.body.data.campaignId;
    const campaign = await Campaign.findById(id).lean();
    expect(campaign).toMatchObject({
      name: "Autumn promo",
      status: "draft",
      totalRecipients: 3,
    });

    // In their own collection, not embedded — the whole point of
    // `CampaignRecipient`. And each keeps the index the job id is built from.
    const recipients = await CampaignRecipient.find({ campaignId: id })
      .sort({ index: 1 })
      .lean();
    expect(recipients.map((r) => r.index)).toEqual([0, 1, 2]);
    expect(recipients.map((r) => r.jid)).toEqual(RECIPIENTS.map((r) => r.jid));
  });

  test("creating does not queue anything", async () => {
    // Two steps on purpose: the operator reviews the draft, and only then
    // starts it. A create that queued would send before anyone had looked.
    const res = await createOverHttp();
    expect(res.status).toBe(200);
    expect(await queuedJobIds()).toEqual([]);
  });

  test.each([
    ["no name", { name: "" }],
    ["no message", { text: "" }],
    ["no recipients", { recipients: [] }],
  ])("%s is refused, and no campaign is written", async (_label, overrides) => {
    const res = await createOverHttp(overrides);
    expect(res.status).toBe(400);
    expect(await Campaign.countDocuments()).toBe(0);
  });

  test("more than the ceiling is refused before anything is written", async () => {
    // The ceiling is the service's, and the controller enforces it too so the
    // uploaded media is cleaned up with the refusal. 5,001 rows must not reach
    // MongoDB to find that out.
    const many = Array.from({ length: 5_001 }, (_, index) => ({
      jid: `2010000${String(index).padStart(5, "0")}@s.whatsapp.net`,
      name: `Person ${index}`,
    }));
    const res = await createOverHttp({ recipients: many });

    expect(res.status).toBe(400);
    expect(await Campaign.countDocuments()).toBe(0);
    expect(await CampaignRecipient.countDocuments()).toBe(0);
  });

  test("a malformed recipient string is refused rather than parsed as nothing", async () => {
    // The multipart path sends `recipientJids` as a JSON *string*. A parse
    // failure that fell back to `[]` would create a campaign addressed to
    // nobody and report success.
    const send = await browser(agent);
    const res = await send("post", "/api/campaign").send({
      name: "Broken",
      text: "Hello",
      recipientJids: "{not json",
    });

    expect(res.status).toBe(400);
    expect(await Campaign.countDocuments()).toBe(0);
  });

  test("recipients sent as a JSON string are accepted, and are the same campaign", async () => {
    const send = await browser(agent);
    const res = await send("post", "/api/campaign").send({
      name: "Multipart shape",
      text: "Hello",
      recipientJids: JSON.stringify(RECIPIENTS),
    });

    expect(res.status).toBe(200);
    const recipients = await CampaignRecipient.find({
      campaignId: res.body.data.campaignId,
    }).lean();
    expect(recipients).toHaveLength(3);
  });

  test("a Telegram campaign must say which identity sends it", async () => {
    // The bot and the personal account are different senders with different
    // chats; the server cannot guess, and guessing would send from the wrong
    // account.
    const refused = await createOverHttp({ platform: "telegram" });
    expect(refused.status).toBe(400);

    const accepted = await createOverHttp({
      platform: "telegram",
      telegramIdentity: "bot",
      recipients: [{ jid: "-1001234567890", name: "Group" }],
    });
    expect(accepted.status).toBe(200);
  });

  test("a Telegram chat id is stored as given, not normalised into a JID", async () => {
    // `normalizeJid` would strip the leading minus and append
    // `@s.whatsapp.net`, addressing a WhatsApp number that has nothing to do
    // with the chat.
    const res = await createOverHttp({
      platform: "telegram",
      telegramIdentity: "bot",
      recipients: [{ jid: "-1001234567890", name: "Group" }],
    });

    const [recipient] = await CampaignRecipient.find({
      campaignId: res.body.data.campaignId,
    }).lean();
    expect(recipient.jid).toBe("-1001234567890");
  });

  test("{{name}} is answered per recipient at creation, not at send time", async () => {
    const res = await createOverHttp({ text: "Hi {{name}}, welcome" });

    const recipients = await CampaignRecipient.find({
      campaignId: res.body.data.campaignId,
    })
      .sort({ index: 1 })
      .lean();
    expect(recipients.map((r) => r.personalizedText)).toEqual([
      "Hi Sara, welcome",
      "Hi Omar, welcome",
      "Hi Nour, welcome",
    ]);
    // Recorded on the campaign rather than derived, because deciding whether a
    // bulk edit is allowed would otherwise mean scanning every recipient.
    const campaign = await Campaign.findById(res.body.data.campaignId).lean();
    expect(campaign.personalized).toBe(true);
  });

  test("a signed-out request is refused", async () => {
    const anonymous = http.newAgent();
    const send = await browser(anonymous);
    const res = await send("post", "/api/campaign").send({
      name: "Uninvited",
      text: "Hello",
      recipients: RECIPIENTS,
    });
    expect(res.status).toBe(401);
    expect(await Campaign.countDocuments()).toBe(0);
  });
});

describe("queueing a campaign", () => {
  /** A draft, straight into MongoDB — this block is about the second step. */
  async function draft(overrides = {}) {
    const res = await createOverHttp(overrides);
    expect(res.status).toBe(200);
    return res.body.data.campaignId;
  }

  test("one job per recipient, with the deterministic id re-queueing depends on", async () => {
    const id = await draft();
    const send = await browser(agent);
    const res = await send("post", `/api/campaign/${id}/queue`).send({});

    expect(res.status).toBe(200);
    // The status is read back from the write, not from the document as it was
    // before it — see the `/api/v1` regression test of the same name.
    expect(res.body.data).toMatchObject({ status: "queued", totalJobs: 3 });
    expect(await queuedJobIds()).toEqual([
      `campaign-${id}-0`,
      `campaign-${id}-1`,
      `campaign-${id}-2`,
    ]);
  });

  test("queueing the same campaign twice adds nothing the second time", async () => {
    // The idempotency the deterministic id buys. BullMQ refuses a duplicate
    // id, so a retried hand-off tops up what is missing instead of sending the
    // whole campaign again.
    const id = await draft();
    const send = await browser(agent);
    await send("post", `/api/campaign/${id}/queue`).send({});
    const before = await queuedJobIds();

    // Put it back to draft so the service will attempt the fan-out again —
    // this is the shape a partial failure leaves behind.
    await Campaign.updateOne({ _id: id }, { $set: { status: "draft" } });
    await send("post", `/api/campaign/${id}/queue`).send({});

    expect(await queuedJobIds()).toEqual(before);
  });

  test("each job carries its own recipient and its own delay", async () => {
    const id = await draft();
    const send = await browser(agent);
    await send("post", `/api/campaign/${id}/queue`).send({});

    const jobs = await queues.messageQueue.getJobs(["waiting", "delayed"]);
    const byIndex = new Map(jobs.map((job) => [job.data.recipientIndex, job]));
    expect([...byIndex.keys()].sort()).toEqual([0, 1, 2]);
    expect(byIndex.get(0).data.jid).toBe(RECIPIENTS[0].jid);
    expect(byIndex.get(2).data.jid).toBe(RECIPIENTS[2].jid);

    // Spaced out: WhatsApp bans an account that sends a burst, which is the
    // entire reason `delayMinSeconds`/`delayMaxSeconds` exist.
    const delays = [0, 1, 2].map((index) => byIndex.get(index).opts.delay ?? 0);
    expect(delays[1]).toBeGreaterThan(delays[0]);
    expect(delays[2]).toBeGreaterThan(delays[1]);
  });

  test("a campaign that is already queued is refused rather than sent twice", async () => {
    const id = await draft();
    const send = await browser(agent);
    await send("post", `/api/campaign/${id}/queue`).send({});
    const res = await send("post", `/api/campaign/${id}/queue`).send({});

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });

  test("an unknown campaign is a 404, not a 500", async () => {
    const send = await browser(agent);
    const res = await send(
      "post",
      "/api/campaign/64b7f1f1f1f1f1f1f1f1f1f1/queue",
    ).send({});
    expect(res.status).toBe(404);
  });
});

describe("working hours", () => {
  /**
   * A window that is shut right now and opens in about two hours.
   *
   * Every day stays a working day: with none, `nextAvailableSlot` searches a
   * fortnight, gives up and returns the original time, so a campaign that
   * should have been held would be queued with no delay and the test would
   * pass for the wrong reason. Local hours, because `minutesFromMidnight`
   * reads `getHours()`.
   */
  async function closedUntilLater() {
    const opensAt = (new Date().getHours() + 2) % 24;
    await Settings.findOneAndUpdate(
      {},
      {
        $set: {
          workingHours: {
            enabled: true,
            startHour: opensAt,
            startMinute: 0,
            endHour: (opensAt + 1) % 24,
            endMinute: 0,
            workingDays: [0, 1, 2, 3, 4, 5, 6],
          },
        },
      },
      { upsert: true },
    );
  }

  test("a send outside them is a question, not a failure", async () => {
    // 200 with `success: false` and a code: the operator has to choose between
    // adjusting to the next slot and bypassing. A 4xx here would make a client
    // report an error and never offer the choice — which is how a campaign
    // goes out at 3am, or never goes out at all.
    await closedUntilLater();
    const res = await createOverHttp();
    const id = res.body.data.campaignId;

    const send = await browser(agent);
    const queued = await send("post", `/api/campaign/${id}/queue`).send({});

    expect(queued.status).toBe(200);
    expect(queued.body).toMatchObject({
      success: false,
      code: "OUTSIDE_WORKING_HOURS",
    });
    // The extras land under `details` — the response shaper moves anything
    // beyond `{success, error, code}` there, and the page reads
    // `result.details.nextSlot` to fill in its dialog.
    expect(queued.body.details).toMatchObject({
      warning: true,
      options: ["adjust", "bypass"],
    });
    expect(queued.body.details.nextSlot).toEqual(expect.any(String));
    // And nothing was queued while the question is unanswered.
    expect(await queuedJobIds()).toEqual([]);
  });

  test("bypassing sends it anyway", async () => {
    await closedUntilLater();
    const id = (await createOverHttp()).body.data.campaignId;

    const send = await browser(agent);
    const res = await send("post", `/api/campaign/${id}/queue`).send({
      bypassWorkingHours: true,
    });

    expect(res.status).toBe(200);
    expect(await queuedJobIds()).toHaveLength(3);
  });

  test("bypass is accepted as the string a form posts, not only as a boolean", async () => {
    // Multipart and urlencoded bodies carry `"true"`, and a strict `=== true`
    // would silently re-ask the question forever.
    await closedUntilLater();
    const id = (await createOverHttp()).body.data.campaignId;

    const send = await browser(agent);
    const res = await send("post", `/api/campaign/${id}/queue`).send({
      bypassWorkingHours: "true",
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

describe("reading and deleting", () => {
  test("the detail response pages its recipients rather than sending them all", async () => {
    const id = (await createOverHttp()).body.data.campaignId;
    const send = await browser(agent);

    const res = await send("get", `/api/campaign/${id}?recipientLimit=2`);
    expect(res.status).toBe(200);
    expect(res.body.data.campaign.recipients).toHaveLength(2);
  });

  test("`recipientLimit=1` is what the details dialog asks for, and is honoured", async () => {
    // The dialog shows counts, not names. If the limit were ignored, opening a
    // campaign from a queue row would pull five thousand sub-documents to
    // render four numbers.
    const id = (await createOverHttp()).body.data.campaignId;
    const send = await browser(agent);

    const res = await send("get", `/api/campaign/${id}?recipientLimit=1`);
    expect(res.body.data.campaign.recipients).toHaveLength(1);
    expect(res.body.data.campaign.totalRecipients).toBe(3);
  });

  test("deleting a campaign deletes its recipients", async () => {
    // They are not sub-documents any more, so nothing removes them
    // implicitly — a missed delete leaves orphans in a collection that only
    // grows.
    const id = (await createOverHttp()).body.data.campaignId;
    const send = await browser(agent);

    const res = await send("delete", `/api/campaign/${id}`);
    expect(res.status).toBe(200);
    expect(await Campaign.countDocuments()).toBe(0);
    expect(await CampaignRecipient.countDocuments({ campaignId: id })).toBe(0);
  });

  test("an unknown id reads as 404", async () => {
    const send = await browser(agent);
    const res = await send("get", "/api/campaign/64b7f1f1f1f1f1f1f1f1f1f1");
    expect(res.status).toBe(404);
  });

  test("no response carries a recipient's raw message key", async () => {
    // The DTO layer's whole purpose. A message key is what addresses an edit
    // or a recall, and it has no business in an HTTP response.
    const id = (await createOverHttp()).body.data.campaignId;
    const send = await browser(agent);

    const res = await send("get", `/api/campaign/${id}`);
    const body = JSON.stringify(res.body);
    expect(body).not.toMatch(/messageKey/);
    expect(body).not.toMatch(/__v/);
  });
});

describe("editing a delivered campaign", () => {
  test("an empty replacement body is refused", async () => {
    // Applying it would blank the message for everyone still queued.
    const id = (await createOverHttp()).body.data.campaignId;
    const send = await browser(agent);

    const res = await send("patch", `/api/campaign/${id}/message`).send({
      text: "   ",
    });
    expect(res.status).toBe(400);
  });

  test("a personalized campaign refuses a bulk edit but still allows a recall", async () => {
    // One replacement body would overwrite every recipient's own rendering —
    // so editing is refused and recalling is not. The recall needs something
    // delivered to address, which is what the message keys below stand for:
    // WhatsApp identifies an edit or a recall by the original key, and it is
    // the only surviving handle once the queue has deleted the media.
    const id = (await createOverHttp({ text: "Hi {{name}}" })).body.data
      .campaignId;
    const send = await browser(agent);

    const edit = await send("patch", `/api/campaign/${id}/message`).send({
      text: "Corrected",
    });
    expect(edit.status).toBe(400);

    await CampaignRecipient.updateMany(
      { campaignId: id },
      {
        $set: {
          status: "sent",
          sentAt: new Date(),
          messageKey: JSON.stringify({
            id: "3EB0",
            remoteJid: "201000000001@s.whatsapp.net",
            fromMe: true,
          }),
        },
      },
    );

    const recall = await send("delete", `/api/campaign/${id}/message`);
    expect(recall.status).toBe(200);
    expect(recall.body.data.queued).toBeGreaterThan(0);
  });

  test("nothing delivered means there is nothing to recall, and it says so", async () => {
    // Rather than reporting success over a no-op: an operator who believes a
    // recall went out stops trying to contain the mistake.
    const id = (await createOverHttp()).body.data.campaignId;
    const send = await browser(agent);

    const res = await send("delete", `/api/campaign/${id}/message`);
    expect(res.status).toBe(400);
  });
});
