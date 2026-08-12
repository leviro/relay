import crypto from "node:crypto";
import http from "node:http";
import { WEBHOOK_HEADERS } from "../../src/events/webhookEvents.js";
import { Webhook } from "../../src/models/Webhook.js";
import { clearCollections, startMongo } from "./harness.js";

/**
 * What a webhook receiver actually receives.
 *
 * The unit tests cover the SSRF guard's verdicts and the signature function;
 * neither of them sends anything. This file is the other half: a **real HTTP
 * server** on a kernel-assigned port stands in for the customer's endpoint,
 * and the delivery that reaches it went through the real
 * `deliverWebhook` — real signing, real headers, real body, real
 * status handling, real failure accounting.
 *
 * The one thing doubled is `resolvePublicDestination`, and only because its
 * job is to refuse exactly the address a local receiver has to live on. That
 * is the network boundary and nothing below it is stubbed: the request still
 * goes out over TCP through `requestThroughAgent` with a pinned lookup, which
 * is what production does.
 *
 * The headers are a **public contract** — an integration verifies
 * `X-WA-Signature` and reads `X-WA-Delivery` to deduplicate — so they are
 * asserted by name and by value, not by shape.
 */

let mongo;
let receiver;
let deliverWebhook;
let emitWebhookEvent;
let encodeSecret;
let baseUrl;

/** Every request the receiver has taken, with its headers and raw body. */
let received = [];
/** What the receiver answers next: `{status, body, headers}`. */
let respondWith = { status: 200, body: "ok" };
/** Every delivery `emitWebhookEvent` handed to the queue. */
let enqueued = [];

beforeAll(async () => {
  mongo = await startMongo();

  const { jest } = await import("@jest/globals");
  // Only the guard's verdict is replaced. It exists to refuse loopback, which
  // is precisely where a test receiver must be, and the pinned address it
  // returns is still what the socket connects to.
  jest.unstable_mockModule("../../src/lib/ssrfGuard.js", () => ({
    MAX_RESPONSE_BYTES: 64 * 1024,
    resolvePublicDestination: async (url) => ({
      url,
      addresses: [{ address: "127.0.0.1", family: 4 }],
    }),
    normalizeWebhookUrl: (url) => url,
    isBlockedAddress: () => false,
  }));
  // The queue is the other boundary: `emitWebhookEvent` does only the cheap
  // half inline — find subscribers, enqueue — and recording that is the whole
  // of what there is to assert about it. BullMQ itself has its own suite.
  jest.unstable_mockModule("../../src/queues/webhookQueue.js", () => ({
    addWebhookDelivery: async (job) => {
      enqueued.push(job);
      return { id: `job-${enqueued.length}` };
    },
  }));

  ({ deliverWebhook, emitWebhookEvent, encodeSecret } = await import(
    "../../src/services/webhooks.js"
  ));

  receiver = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      received.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      res.writeHead(respondWith.status, respondWith.headers ?? {});
      res.end(respondWith.body ?? "");
    });
  });
  await new Promise((resolve) => receiver.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${receiver.address().port}`;
}, 120_000);

afterAll(async () => {
  await new Promise((resolve) => receiver?.close(resolve));
  await mongo?.stop();
});

beforeEach(async () => {
  await clearCollections();
  received = [];
  enqueued = [];
  respondWith = { status: 200, body: "ok" };
});

let secretCounter = 0;

/**
 * A subscriber pointed at the test receiver.
 *
 * Written through `encodeSecret`, the same function the controller uses, so
 * the stored value is real AES-256-GCM ciphertext under the real purpose salt
 * — the delivery has to decrypt it, and a fixture that stored the plaintext
 * would skip the half of the path most likely to break.
 */
async function subscriber(overrides = {}) {
  secretCounter += 1;
  const secret = crypto.randomBytes(32).toString("hex");
  const created = await Webhook.create({
    name: `Receiver ${secretCounter}`,
    url: `${baseUrl}/hook`,
    events: ["message.sent"],
    createdBy: "tests",
    ...encodeSecret(secret),
    ...overrides,
  });
  return { id: String(created._id), secret };
}

/** A delivery for a webhook id. */
const delivery = (webhookId, overrides = {}) => ({
  webhookId: String(webhookId),
  event: "message.sent",
  deliveryId: "d-1",
  occurredAt: "2026-08-11T10:00:00.000Z",
  payload: { messageId: "m1", to: "201000000001@s.whatsapp.net" },
  ...overrides,
});

describe("what is sent", () => {
  test("a POST with the event, the delivery id and the payload", async () => {
    const hook = await subscriber();
    const result = await deliverWebhook(delivery(hook.id));

    expect(result.status).toBe(200);
    expect(received).toHaveLength(1);
    expect(received[0].method).toBe("POST");
    expect(JSON.parse(received[0].body)).toEqual({
      event: "message.sent",
      deliveryId: "d-1",
      occurredAt: "2026-08-11T10:00:00.000Z",
      data: { messageId: "m1", to: "201000000001@s.whatsapp.net" },
    });
  });

  test("the contract headers are present, spelled exactly as documented", async () => {
    const hook = await subscriber();
    await deliverWebhook(delivery(hook.id));

    const headers = received[0].headers;
    // Node lowercases incoming header names; the constants are what the
    // sender writes and what docs/API.md publishes.
    expect(headers[WEBHOOK_HEADERS.EVENT.toLowerCase()]).toBe("message.sent");
    expect(headers[WEBHOOK_HEADERS.DELIVERY.toLowerCase()]).toBe("d-1");
    expect(headers[WEBHOOK_HEADERS.TIMESTAMP.toLowerCase()]).toMatch(/^\d+$/);
    expect(headers["content-type"]).toMatch(/application\/json/);
    expect(headers["user-agent"]).toBe("wa-scheduler-webhooks/1");
  });

  test("the signature covers the timestamp and the body together", async () => {
    // A MAC over the body alone stays valid for as long as the secret does —
    // a captured delivery could be replayed a year later and still verify.
    const hook = await subscriber();
    await deliverWebhook(delivery(hook.id));

    const { headers, body } = received[0];
    const timestamp = headers[WEBHOOK_HEADERS.TIMESTAMP.toLowerCase()];
    const expected = crypto
      .createHmac("sha256", hook.secret)
      .update(`${timestamp}.${body}`)
      .digest("hex");

    expect(headers[WEBHOOK_HEADERS.SIGNATURE.toLowerCase()]).toBe(
      `sha256=${expected}`,
    );
  });

  test("the secret is never in the request, only its MAC", async () => {
    const hook = await subscriber();
    await deliverWebhook(delivery(hook.id));

    const wire = JSON.stringify(received[0]);
    expect(wire).not.toContain(hook.secret);
  });

  test("a webhook with no secret is delivered unsigned rather than not at all", async () => {
    const hook = await subscriber();
    await Webhook.updateOne({ _id: hook.id }, { $unset: { secret: 1 } });

    await deliverWebhook(delivery(hook.id));
    expect(received).toHaveLength(1);
    expect(
      received[0].headers[WEBHOOK_HEADERS.SIGNATURE.toLowerCase()],
    ).toBeUndefined();
  });
});

describe("what counts as a failure", () => {
  test("a 500 throws, so BullMQ retries it", async () => {
    respondWith = { status: 500, body: "kaboom" };
    const hook = await subscriber();

    await expect(deliverWebhook(delivery(hook.id))).rejects.toThrow(/500/);
  });

  test("a 404 throws too — an answer is not the same as a delivery", async () => {
    // Without an explicit status check every delivery "succeeds", because the
    // transport did.
    respondWith = { status: 404, body: "no such hook" };
    const hook = await subscriber();

    await expect(deliverWebhook(delivery(hook.id))).rejects.toThrow(/404/);
  });

  test("a redirect to a private address is reported, never followed", async () => {
    // `requestThroughAgent` follows redirects for GET and HEAD only, and a
    // delivery is a POST — so this comes back as a non-2xx rather than as a
    // request to the cloud metadata endpoint.
    respondWith = {
      status: 302,
      headers: { Location: "http://169.254.169.254/latest/meta-data/" },
      body: "",
    };
    const hook = await subscriber();

    await expect(deliverWebhook(delivery(hook.id))).rejects.toThrow(/302/);
    expect(received).toHaveLength(1);
  });

  test("the error carries a slice of the receiver's body, not the whole thing", async () => {
    // Enough for an operator to see what the endpoint objected to, bounded so
    // a chatty 4xx does not become a 20 KB log line.
    respondWith = { status: 422, body: `Bad payload: ${"x".repeat(5_000)}` };
    const hook = await subscriber();

    const error = await deliverWebhook(delivery(hook.id)).catch((err) => err);
    expect(error.message).toMatch(/^Endpoint returned 422: Bad payload: x+$/);
    expect(error.message.length).toBeLessThan(400);
  });

  test("a receiver that answers with megabytes is cut off, not buffered", async () => {
    // Inside a queue handler this is the difference between a failed delivery
    // and a worker holding a hostile endpoint's whole response in its heap.
    respondWith = { status: 500, body: "x".repeat(200_000) };
    const hook = await subscriber();

    await expect(deliverWebhook(delivery(hook.id))).rejects.toThrow(
      /exceeded \d+ bytes/,
    );
  });

  test("only the last attempt is counted against the circuit breaker", async () => {
    // Otherwise one flaky delivery burns six of the twenty failures a webhook
    // is allowed before it is disabled.
    respondWith = { status: 500, body: "kaboom" };
    const hook = await subscriber();

    await expect(deliverWebhook(delivery(hook.id), {})).rejects.toThrow();
    expect((await Webhook.findById(hook.id).lean()).consecutiveFailures).toBe(
      0,
    );

    await expect(
      deliverWebhook(delivery(hook.id), { lastAttempt: true }),
    ).rejects.toThrow();
    expect((await Webhook.findById(hook.id).lean()).consecutiveFailures).toBe(
      1,
    );
  });

  test("a run of failures disables the webhook and says why", async () => {
    respondWith = { status: 500, body: "kaboom" };
    const hook = await subscriber();
    await Webhook.updateOne(
      { _id: hook.id },
      { $set: { consecutiveFailures: 19 } },
    );

    await expect(
      deliverWebhook(delivery(hook.id), { lastAttempt: true }),
    ).rejects.toThrow();

    const stored = await Webhook.findById(hook.id).lean();
    expect(stored.enabled).toBe(false);
    expect(stored.disabledReason).toMatch(/consecutive failures/i);
  });

  test("a success clears the failure run and records the status", async () => {
    const hook = await subscriber();
    await Webhook.updateOne(
      { _id: hook.id },
      { $set: { consecutiveFailures: 5, lastError: "kaboom" } },
    );

    await deliverWebhook(delivery(hook.id));

    const stored = await Webhook.findById(hook.id).lean();
    expect(stored).toMatchObject({
      consecutiveFailures: 0,
      lastStatus: "success",
      lastStatusCode: 200,
      lastError: null,
      deliveredCount: 1,
    });
  });
});

describe("what is not sent at all", () => {
  test("a disabled webhook is skipped without a request", async () => {
    const hook = await subscriber();
    await Webhook.updateOne({ _id: hook.id }, { $set: { enabled: false } });

    expect(await deliverWebhook(delivery(hook.id))).toEqual({
      skipped: "webhook disabled",
    });
    expect(received).toHaveLength(0);
  });

  test("a webhook deleted between queueing and delivery is skipped, not an error", async () => {
    // The queue holds jobs for minutes; an operator deleting a subscription in
    // that window should not produce a run of retried failures.
    const hook = await subscriber();
    await Webhook.deleteOne({ _id: hook.id });

    expect(await deliverWebhook(delivery(hook.id))).toEqual({
      skipped: "webhook deleted",
    });
    expect(received).toHaveLength(0);
  });
});

describe("who gets an event", () => {
  test("one delivery per subscriber to that event, and nobody else", async () => {
    const wanted = await subscriber({ events: ["message.sent"] });
    await subscriber({ events: ["campaign.completed"] });
    const both = await subscriber({
      events: ["message.sent", "message.failed"],
    });

    expect(await emitWebhookEvent("message.sent", { messageId: "m1" })).toBe(2);
    expect(enqueued.map((job) => job.webhookId).sort()).toEqual(
      [wanted.id, both.id].sort(),
    );
    // Each carries its own delivery id, which is what a receiver deduplicates
    // on — one shared id across subscribers would make the second look like a
    // repeat of the first.
    expect(new Set(enqueued.map((job) => job.deliveryId)).size).toBe(2);
  });

  test("a disabled subscriber is not a subscriber", async () => {
    const hook = await subscriber();
    await Webhook.updateOne({ _id: hook.id }, { $set: { enabled: false } });

    expect(await emitWebhookEvent("message.sent", {})).toBe(0);
    expect(enqueued).toHaveLength(0);
  });

  test("an event nobody subscribes to costs nothing", async () => {
    await subscriber({ events: ["campaign.completed"] });

    expect(await emitWebhookEvent("message.failed", {})).toBe(0);
    expect(enqueued).toHaveLength(0);
  });

  test("the emitter never throws — the real work is already done", async () => {
    // Every caller has already sent the message or finished the campaign. A
    // webhook is a notification *about* that, and it must not be able to undo
    // it or turn a successful send into a failed job.
    await subscriber();
    const { Webhook: model } = await import("../../src/models/Webhook.js");
    const find = model.find;
    model.find = () => {
      throw new Error("MongoDB is unreachable");
    };
    try {
      await expect(emitWebhookEvent("message.sent", {})).resolves.toBe(0);
    } finally {
      model.find = find;
    }
  });
});
