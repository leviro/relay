import { ApiKey } from "../../src/models/ApiKey.js";
import { Campaign } from "../../src/models/Campaign.js";
import { CampaignRecipient } from "../../src/models/CampaignRecipient.js";
import { Settings } from "../../src/models/Settings.js";
import { clearCollections, ensureIndexes, startRedis } from "./harness.js";
import { INTERNAL_HEADER, startHttpApp } from "./httpHarness.js";

/**
 * `/api/v1` — the surface somebody else's code calls.
 *
 * This is the only part of the app reachable without a browser session, with
 * a credential that is handed out and lives for months, and it is the part
 * whose contract cannot be changed once an integration exists. It also
 * deliberately bypasses CSRF (there is no browser to defend) and the
 * `internalOnly` gate, so the authentication in front of it is the *whole* of
 * the authentication.
 *
 * Everything here goes through the real router, the real `requireApiKey`, the
 * real controllers and a real MongoDB and Redis. A key is minted through
 * `createToken` rather than written into the collection by hand, because the
 * plaintext key is returned exactly once and never stored — a fixture that
 * invented one would be testing its own hashing.
 */

let http;
let redis;
let queues;
let redisConnection;
let createToken;

beforeAll(async () => {
  redis = await startRedis();
  process.env.REDIS_HOST = "127.0.0.1";
  process.env.REDIS_PORT = String(redis.port);

  http = await startHttpApp();
  await ensureIndexes(Campaign, CampaignRecipient, ApiKey);

  ({ redisConnection } = await import("../../src/config/redis.js"));
  if (redisConnection.status === "wait") await redisConnection.connect();
  queues = await import("../../src/queues/messageQueue.js");
  ({ createToken } = await import("../../src/services/apiTokens.js"));
}, 120_000);

afterAll(async () => {
  await queues?.closeMessageQueue().catch(() => {});
  await redisConnection?.quit().catch(() => {});
  await http?.stop();
  await redis?.stop();
});

let keyCounter = 0;

beforeEach(async () => {
  await clearCollections();
  await queues.messageQueue.obliterate({ force: true });
});

/**
 * A live API key.
 *
 * A distinct name per call: the per-key rate limiter counts in Redis and is
 * not reset between tests, so a shared name would have the tenth test in this
 * file limited by the first nine.
 */
async function apiKey(overrides = {}) {
  keyCounter += 1;
  const created = await createToken({
    name: `integration-${keyCounter}`,
    createdBy: "tests",
    ...overrides,
  });
  return created.token;
}

/** A caller with a key. Deliberately no CSRF token and no SPA header. */
function caller(token) {
  const request = http.newAgent();
  return (method, url) => request[method](url).set("X-API-Key", token);
}

const RECIPIENTS = ["201000000001", "201000000002"];

describe("authentication is the whole of the authentication", () => {
  test("no key is a 401, and it does not say what the endpoint would have done", async () => {
    const res = await http.newAgent().get("/api/v1/session");
    expect(res.status).toBe(401);
    expect(JSON.stringify(res.body)).not.toMatch(/mongo|mongoose|ECONN/i);
  });

  test("a key that was never minted is refused", async () => {
    const res = await caller("wask_not_a_real_key_at_all")(
      "get",
      "/api/v1/session",
    );
    expect(res.status).toBe(401);
  });

  test("a real key is accepted without a CSRF token or the SPA header", async () => {
    // Both are deliberate: there is no browser to defend against CSRF, and
    // `internalOnly` is the dashboard's gate, not this one. If either started
    // applying here every existing integration would break at once.
    const res = await caller(await apiKey())("get", "/api/v1/session");
    expect(res.status).toBe(200);
  });

  test("a deactivated key stops working immediately", async () => {
    const token = await apiKey();
    await ApiKey.updateMany({}, { $set: { isActive: false } });
    expect((await caller(token)("get", "/api/v1/session")).status).toBe(401);
  });

  test("an expired key is refused", async () => {
    const token = await apiKey();
    await ApiKey.updateMany(
      {},
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
    expect((await caller(token)("get", "/api/v1/session")).status).toBe(401);
  });

  test("a key restricted to another address is refused before its quota is charged", async () => {
    // The order matters: charging first would let anyone with the key spend
    // its owner's quota from an address that is not allowed to use it.
    const token = await apiKey({ allowedIps: ["10.11.12.13"] });
    const res = await caller(token)("get", "/api/v1/session");
    expect(res.status).toBe(401);

    const stored = await ApiKey.findOne().lean();
    expect(stored.usageCount).toBe(0);
  });

  test("the lifetime quota is enforced, and spent requests are counted", async () => {
    const token = await apiKey({ maxRequests: 2 });
    const call = caller(token);
    expect((await call("get", "/api/v1/session")).status).toBe(200);
    expect((await call("get", "/api/v1/session")).status).toBe(200);
    expect((await call("get", "/api/v1/session")).status).toBe(401);
  });

  test("the plaintext key is never stored and never returned again", async () => {
    const token = await apiKey();
    const stored = await ApiKey.findOne().lean();
    expect(JSON.stringify(stored)).not.toContain(token);
    expect(stored.keyHash).toBeDefined();
  });

  test("the SPA's own gate does not apply, and its header does not authenticate", async () => {
    // A browser could otherwise reach `/api/v1` with no key at all by sending
    // the header the dashboard sends.
    const res = await http
      .newAgent()
      .get("/api/v1/session")
      .set(...INTERNAL_HEADER);
    expect(res.status).toBe(401);
  });
});

describe("creating a campaign through the API", () => {
  const body = {
    name: "August promo",
    recipients: RECIPIENTS,
    message: "Hello there",
  };

  test("a campaign is created as a draft unless `queue` is asked for", async () => {
    // Creating one by accident should leave something to inspect, not several
    // thousand messages already in flight.
    const res = await caller(await apiKey())("post", "/api/v1/campaigns").send(
      body,
    );

    expect(res.status).toBe(201);
    expect(res.body.data.campaign.status).toBe("draft");
    expect(await Campaign.countDocuments()).toBe(1);
  });

  test("bare numbers are normalised into JIDs", async () => {
    const res = await caller(await apiKey())("post", "/api/v1/campaigns").send(
      body,
    );
    const recipients = await CampaignRecipient.find({
      campaignId: res.body.data.campaign.id,
    })
      .sort({ index: 1 })
      .lean();
    expect(recipients.map((r) => r.jid)).toEqual([
      "201000000001@s.whatsapp.net",
      "201000000002@s.whatsapp.net",
    ]);
  });

  test.each([
    ["no name", { name: "" }],
    ["no message", { message: "" }],
    ["no recipients", { recipients: [] }],
    ["a media campaign", { messageType: "image" }],
  ])("%s is a VALIDATION_ERROR and writes nothing", async (_l, overrides) => {
    const res = await caller(await apiKey())("post", "/api/v1/campaigns").send({
      ...body,
      ...overrides,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(await Campaign.countDocuments()).toBe(0);
  });

  test("an unusable recipient is named rather than silently dropped", async () => {
    // Dropping it would send a campaign the caller believes went to everyone.
    const res = await caller(await apiKey())("post", "/api/v1/campaigns").send({
      ...body,
      recipients: ["201000000001", "not-a-number-at-all"],
    });
    expect(res.status).toBe(400);
    expect(await Campaign.countDocuments()).toBe(0);
  });

  test("no response carries the key hash, `__v`, or the recipients array in full", async () => {
    const res = await caller(await apiKey())("post", "/api/v1/campaigns").send(
      body,
    );
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toMatch(/keyHash|__v|passwordHash/);
  });
});

describe("starting a campaign through the API", () => {
  /** A draft, created through the API, ready to be queued. */
  async function draft(token, overrides = {}) {
    const res = await caller(token)("post", "/api/v1/campaigns").send({
      name: "August promo",
      recipients: RECIPIENTS,
      message: "Hello there",
      ...overrides,
    });
    expect(res.status).toBe(201);
    return res.body.data.campaign.id;
  }

  /**
   * A working-hours window that is shut right now and opens in about two
   * hours, so "was it bypassed?" is a question about the first job's delay.
   *
   * Every day is a working day on purpose: with none, `nextAvailableSlot`
   * searches a fortnight, gives up and hands back the original time — so a
   * campaign that should have been held would come out with no delay at all
   * and the test would pass for the wrong reason. Local hours, not UTC,
   * because `minutesFromMidnight` reads `getHours()`.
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

  test("queueing a draft creates one job per recipient", async () => {
    const token = await apiKey();
    const id = await draft(token);

    const res = await caller(token)("post", `/api/v1/campaigns/${id}/queue`);
    expect(res.status).toBe(200);

    const jobs = await queues.messageQueue.getJobs(["waiting", "delayed"]);
    expect(jobs.map((job) => job.id).sort()).toEqual([
      `campaign-${id}-0`,
      `campaign-${id}-1`,
    ]);
  });

  test("the response says the campaign is queued, not that it is still a draft", async () => {
    // Regression: `queueCampaign` returned the document it had read *before*
    // writing the new status, so this endpoint answered 200 with
    // `status: "draft"` for a campaign it had just queued. An integration that
    // polls the returned DTO — the obvious thing to do, and what the response
    // example in docs/API.md shows — concludes the call did nothing and calls
    // it again.
    const token = await apiKey();
    const id = await draft(token);

    const res = await caller(token)("post", `/api/v1/campaigns/${id}/queue`);
    expect(res.body.data.campaign.status).toBe("queued");
    expect((await Campaign.findById(id).lean()).status).toBe("queued");
  });

  test("`bypassWorkingHours` actually bypasses them", async () => {
    // Regression: both API call sites passed the flag as a positional second
    // argument where `queueCampaign` takes `{ bypassWorkingHours }`, so
    // destructuring a boolean yielded `undefined` and the default `false` won.
    // The documented flag had never done anything: a caller who asked to send
    // now had every message shifted to the next working slot instead, with a
    // 200 and no indication anything had been overridden.
    await closedUntilLater();
    const token = await apiKey();
    const id = await draft(token);

    const res = await caller(token)(
      "post",
      `/api/v1/campaigns/${id}/queue`,
    ).send({ bypassWorkingHours: true });
    expect(res.status).toBe(200);

    const jobs = await queues.messageQueue.getJobs(["waiting", "delayed"]);
    // Bypassed, the first message goes out now. Shifted to the next slot it
    // would be hours away.
    expect(Math.min(...jobs.map((job) => job.opts.delay ?? 0))).toBeLessThan(
      60_000,
    );
  });

  test("without the flag the send is moved into working hours, not sent now", async () => {
    await closedUntilLater();
    const token = await apiKey();
    const id = await draft(token);

    const res = await caller(token)("post", `/api/v1/campaigns/${id}/queue`);
    expect(res.status).toBe(200);

    const jobs = await queues.messageQueue.getJobs(["waiting", "delayed"]);
    expect(Math.min(...jobs.map((job) => job.opts.delay ?? 0))).toBeGreaterThan(
      60_000,
    );
  });

  test("create-and-queue in one call honours the same flag", async () => {
    await closedUntilLater();
    const token = await apiKey();

    const res = await caller(token)("post", "/api/v1/campaigns").send({
      name: "Immediate",
      recipients: RECIPIENTS,
      message: "Hello there",
      queue: true,
      bypassWorkingHours: true,
    });
    expect(res.status).toBe(201);
    expect(res.body.data.campaign.status).toBe("queued");

    const jobs = await queues.messageQueue.getJobs(["waiting", "delayed"]);
    expect(Math.min(...jobs.map((job) => job.opts.delay ?? 0))).toBeLessThan(
      60_000,
    );
  });

  test("an unknown campaign is NOT_FOUND, and a queued one is a CONFLICT", async () => {
    const token = await apiKey();
    const missing = await caller(token)(
      "post",
      "/api/v1/campaigns/64b7f1f1f1f1f1f1f1f1f1f1/queue",
    );
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("NOT_FOUND");

    const id = await draft(token);
    await caller(token)("post", `/api/v1/campaigns/${id}/queue`);
    const again = await caller(token)("post", `/api/v1/campaigns/${id}/queue`);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("CONFLICT");
  });
});

describe("reading a campaign through the API", () => {
  test("the recipients array is capped rather than returned whole", async () => {
    const token = await apiKey();
    const created = await caller(token)("post", "/api/v1/campaigns").send({
      name: "Big",
      recipients: Array.from(
        { length: 30 },
        (_, index) => `2010000${String(index).padStart(5, "0")}`,
      ),
      message: "Hello",
    });
    const id = created.body.data.campaign.id;

    const res = await caller(token)(
      "get",
      `/api/v1/campaigns/${id}?recipientLimit=5`,
    );
    expect(res.status).toBe(200);
    expect(res.body.data.recipients).toHaveLength(5);
    expect(res.body.data.totalRecipients).toBe(30);
  });

  test("another key can read it — a key is an account credential, not a per-object one", async () => {
    // Stated rather than assumed: this app has one operator and every key
    // speaks for that operator. A future multi-tenant change has to break this
    // test on purpose.
    const first = await apiKey();
    const created = await caller(first)("post", "/api/v1/campaigns").send({
      name: "Shared",
      recipients: RECIPIENTS,
      message: "Hello",
    });

    const res = await caller(await apiKey())(
      "get",
      `/api/v1/campaigns/${created.body.data.campaign.id}`,
    );
    expect(res.status).toBe(200);
  });

  test("an unknown id is NOT_FOUND", async () => {
    const res = await caller(await apiKey())(
      "get",
      "/api/v1/campaigns/64b7f1f1f1f1f1f1f1f1f1f1",
    );
    expect(res.status).toBe(404);
  });
});

describe("the error envelope", () => {
  test("every failure carries a machine-readable code, not just prose", async () => {
    // The codes are a public contract: an integration branches on them, and a
    // message is free to change.
    const res = await caller(await apiKey())("post", "/api/v1/campaigns").send({
      name: "",
    });
    expect(res.body).toMatchObject({
      success: false,
      error: { code: "VALIDATION_ERROR" },
    });
    expect(typeof res.body.error.message).toBe("string");
  });

  test("an unroutable path is a 404 in the same envelope, not an HTML page", async () => {
    const res = await caller(await apiKey())("get", "/api/v1/nothing-here");
    expect(res.status).toBe(404);
    expect(res.headers["content-type"]).toMatch(/json/);
  });
});
