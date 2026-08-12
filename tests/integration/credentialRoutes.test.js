import { ApiKey } from "../../src/models/ApiKey.js";
import { Webhook } from "../../src/models/Webhook.js";
import { clearCollections, ensureIndexes } from "./harness.js";
import {
  browser,
  createAdmin,
  INTERNAL_HEADER,
  login,
  startHttpApp,
} from "./httpHarness.js";

/**
 * The two routes in this app that mint a credential, over the real stack.
 *
 * An API key and a webhook signing secret are the same kind of object: a
 * bearer credential that outlives the browser session that created it. Whoever
 * holds the first can send WhatsApp messages as this account without ever
 * seeing the dashboard; whoever holds the second can forge a delivery that the
 * receiver's own signature check accepts. Both are therefore behind
 * `requirePassword`, both are shown exactly once, and neither may reappear in
 * any later response.
 *
 * That is three properties spread across a route file, a middleware, a service
 * and a DTO — no single unit test can hold them together, and the way each one
 * fails is silent. A missing `requirePassword` still returns a working key. A
 * DTO that leaks `keyHash` still renders the page correctly. A `PATCH` that
 * spreads the body still saves the name the operator typed. So this suite goes
 * through HTTP, with the middleware order that production runs.
 *
 * Nothing here reaches the network: no webhook is ever delivered (see
 * `webhookDelivery.test.js` for that), and no key is used against WhatsApp.
 */

let http;
let agent;
let admin;
/**
 * `(method, url) => Test`, built once per test.
 *
 * Deliberately not an `async` wrapper around `browser()`: a supertest `Test`
 * is thenable, so `await wrapper(...)` fires the request before `.send()` is
 * ever called and every body in this file would arrive empty.
 */
let send;

beforeAll(async () => {
  http = await startHttpApp();
  await ensureIndexes(Webhook, ApiKey);
}, 120_000);

afterAll(async () => {
  await http?.stop();
});

beforeEach(async () => {
  await clearCollections();
  agent = http.newAgent();
  admin = await createAdmin();
  await login(agent, admin);
  send = await browser(agent);
});

/** The body a valid webhook creation takes, minus the password. */
const WEBHOOK_BODY = {
  name: "Billing",
  url: "https://hooks.example.com/wa",
  events: ["message.sent"],
};

/** Create a webhook, confirming the password on the way through. */
async function createWebhook(overrides = {}) {
  return send("post", "/api/webhooks").send({
    ...WEBHOOK_BODY,
    password: admin.password,
    ...overrides,
  });
}

/** Create an API token, confirming the password on the way through. */
async function createToken(overrides = {}) {
  return send("post", "/api/auth/tokens").send({
    name: "Integration key",
    password: admin.password,
    ...overrides,
  });
}

describe("minting a credential asks for the password again", () => {
  /**
   * The threat is an unlocked dashboard, not a stolen cookie: a session is
   * eight hours and a key is forever, so the two must not be interchangeable.
   */
  it("refuses to create a webhook without one", async () => {
    const res = await send("post", "/api/webhooks").send(WEBHOOK_BODY);

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("PASSWORD_REQUIRED");
    expect(await Webhook.countDocuments()).toBe(0);
  });

  it("refuses to create an API token without one", async () => {
    const res = await send("post", "/api/auth/tokens").send({
      name: "Integration key",
    });

    expect(res.status).toBe(401);
    expect(res.body.error?.code ?? res.body.code).toBe("PASSWORD_REQUIRED");
    expect(await ApiKey.countDocuments()).toBe(0);
  });

  /**
   * A distinct code from "not confirmed", because the client does different
   * things with them: one opens the prompt, the other shows an error inside
   * the prompt that is already open.
   */
  it("distinguishes a wrong password from a missing one", async () => {
    const res = await send("post", "/api/webhooks").send({
      ...WEBHOOK_BODY,
      password: "not-the-password",
    });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("PASSWORD_INVALID");
    expect(await Webhook.countDocuments()).toBe(0);
  });

  it("refuses to rotate a webhook secret without one", async () => {
    const created = await createWebhook();
    const id = created.body.data.webhook.id;
    const before = await Webhook.findById(id).select("+secret").lean();

    // A second browser: the sudo grant is a cookie, so the confirmation from
    // the first one must not travel.
    const other = http.newAgent();
    await login(other, admin);
    const res = await (await browser(other))(
      "post",
      `/api/webhooks/${id}/secret`,
    ).send({});

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("PASSWORD_REQUIRED");
    const after = await Webhook.findById(id).select("+secret").lean();
    expect(after.secret).toBe(before.secret);
  });

  it("refuses to regenerate an API key without one", async () => {
    const created = await createToken();
    const id = created.body.data.id;
    const before = await ApiKey.findById(id).select("+keyHash").lean();

    const other = http.newAgent();
    await login(other, admin);
    const res = await (await browser(other))(
      "post",
      `/api/auth/tokens/${id}/regenerate`,
    ).send({});

    expect(res.status).toBe(401);
    const after = await ApiKey.findById(id).select("+keyHash").lean();
    expect(after.keyHash).toBe(before.keyHash);
  });

  /**
   * The confirmation is remembered for the browser session, or the operator
   * types their password once per key — which is the pressure that makes
   * people turn the check off.
   */
  it("remembers the confirmation for the rest of the session", async () => {
    await createWebhook();

    // No password in the body this time.
    const second = await send("post", "/api/webhooks").send({
      ...WEBHOOK_BODY,
      name: "Ops",
    });

    expect(second.status).toBe(200);
    expect(second.body.data.secret).toEqual(expect.any(String));
  });

  /**
   * The grant carries the session generation it was minted under, so a
   * password change orphans it along with the token that earned it. Without
   * that, signing in again after a change would silently inherit a
   * confirmation the new session never made.
   */
  it("drops the confirmation when the session generation changes", async () => {
    await createWebhook();

    const changed = await send("post", "/api/auth/change-password").send({
      currentPassword: admin.password,
      newPassword: "an-entirely-different-secret",
    });
    expect(changed.status).toBe(200);

    // The old cookie is dead; sign in again with the new password.
    const fresh = http.newAgent();
    await login(fresh, {
      username: admin.username,
      password: "an-entirely-different-secret",
    });
    const res = await (await browser(fresh))("post", "/api/webhooks").send({
      ...WEBHOOK_BODY,
      name: "After the change",
    });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("PASSWORD_REQUIRED");
  });

  /**
   * `requirePassword` deletes the field before the controller runs, so no
   * handler can persist or log it. The webhook document is the place it would
   * have landed, since `createWebhook` writes several body fields.
   */
  it("never lets the password reach the document it was sent with", async () => {
    const res = await createWebhook();

    const stored = await Webhook.findById(res.body.data.webhook.id)
      .select("+secret")
      .lean();
    expect(JSON.stringify(stored)).not.toContain(admin.password);
  });
});

describe("a secret is shown once and never again", () => {
  it("returns the webhook signing secret only from the create call", async () => {
    const created = await createWebhook();
    const { webhook, secret } = created.body.data;

    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(webhook.secretHint).toBe(
      `${secret.slice(0, 4)}…${secret.slice(-4)}`,
    );

    const list = await send("get", "/api/webhooks").send();
    const one = await send("patch", `/api/webhooks/${webhook.id}`).send({
      description: "Billing events",
    });

    expect(JSON.stringify(list.body)).not.toContain(secret);
    expect(JSON.stringify(one.body)).not.toContain(secret);
    expect(list.body.data.webhooks[0]).not.toHaveProperty("secret");
  });

  it("returns a new secret from rotate and invalidates the old one", async () => {
    const created = await createWebhook();
    const id = created.body.data.webhook.id;
    const first = created.body.data.secret;

    const rotated = await send("post", `/api/webhooks/${id}/secret`).send({});
    const second = rotated.body.data.secret;

    expect(rotated.status).toBe(200);
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(second).not.toBe(first);

    // The stored ciphertext changed too — a rotation that only replaced the
    // hint would leave every previously issued signature still valid.
    const { decryptSecret } = await import("../../src/lib/secretCrypto.js");
    const stored = await Webhook.findById(id).select("+secret").lean();
    expect(decryptSecret(stored.secret, "webhook-secret")).toBe(second);
  });

  it("returns the API key only from create and regenerate", async () => {
    const created = await createToken();
    const { id, token } = created.body.data;

    expect(token).toEqual(expect.any(String));
    expect(token.length).toBeGreaterThan(20);

    const list = await send("get", "/api/auth/tokens").send();
    const one = await send("get", `/api/auth/tokens/${id}`).send();

    expect(JSON.stringify(list.body)).not.toContain(token);
    expect(JSON.stringify(one.body)).not.toContain(token);
  });

  /**
   * `keyHash` is not the key, but it is the verifier: an offline attack
   * against it recovers the key, and unlike a password it has no user-chosen
   * entropy floor to hide behind. It is outside `API_KEY_PROJECTION` for that
   * reason, and this asserts the projection is actually the one in use.
   */
  it("never emits a key hash or a stored secret", async () => {
    await createToken();
    await createWebhook();

    const tokens = await send("get", "/api/auth/tokens").send();
    const webhooks = await send("get", "/api/webhooks").send();

    for (const body of [tokens.body, webhooks.body]) {
      const text = JSON.stringify(body);
      expect(text).not.toContain("keyHash");
      expect(text).not.toMatch(/"secret"\s*:/);
    }
  });
});

describe("an API key stops working the moment it is revoked", () => {
  /**
   * The only test in this file that uses a credential rather than inspecting
   * one. `/api/v1/session` is the cheapest authenticated endpoint on the
   * public surface — it reads connection state and touches nothing else.
   */
  it("accepts the key, then refuses it after delete", async () => {
    const created = await createToken();
    const key = created.body.data.token;

    const before = await http
      .newAgent()
      .get("/api/v1/session")
      .set("X-API-Key", key);
    expect(before.status).toBe(200);

    const deleted = await send(
      "delete",
      `/api/auth/tokens/${created.body.data.id}`,
    ).send();
    expect(deleted.status).toBe(200);

    const after = await http
      .newAgent()
      .get("/api/v1/session")
      .set("X-API-Key", key);
    expect(after.status).toBe(401);
  });

  it("refuses the old key after a regenerate", async () => {
    const created = await createToken();
    const old = created.body.data.token;

    const again = await send(
      "post",
      `/api/auth/tokens/${created.body.data.id}/regenerate`,
    ).send({});
    const fresh = again.body.data.token;

    const withOld = await http
      .newAgent()
      .get("/api/v1/session")
      .set("X-API-Key", old);
    const withNew = await http
      .newAgent()
      .get("/api/v1/session")
      .set("X-API-Key", fresh);

    expect(withOld.status).toBe(401);
    expect(withNew.status).toBe(200);
  });

  it("refuses a deactivated key without deleting it", async () => {
    const created = await createToken();
    const key = created.body.data.token;

    const patched = await send(
      "patch",
      `/api/auth/tokens/${created.body.data.id}`,
    ).send({ isActive: false });
    expect(patched.status).toBe(200);

    const res = await http
      .newAgent()
      .get("/api/v1/session")
      .set("X-API-Key", key);
    expect(res.status).toBe(401);
    expect(await ApiKey.countDocuments()).toBe(1);
  });
});

describe("a webhook URL is validated when it is written", () => {
  /**
   * Not only at delivery time. A typo caught here is a form error; caught at
   * delivery it is a subscription that silently never fires, discovered when
   * somebody asks why the integration is quiet.
   */
  it.each([
    ["a link-local address", "http://169.254.169.254/latest/meta-data/"],
    ["loopback", "http://127.0.0.1:9000/hook"],
    ["a private range", "http://10.0.0.5/hook"],
    ["IPv6 loopback", "http://[::1]/hook"],
    ["a non-HTTP scheme", "file:///etc/passwd"],
    ["credentials in the URL", "https://user:pass@hooks.example.com/wa"],
    ["nonsense", "not a url at all"],
    ["nothing", ""],
  ])("refuses %s", async (_label, url) => {
    const res = await createWebhook({ url });

    expect(res.status).toBe(400);
    expect(await Webhook.countDocuments()).toBe(0);
  });

  it("refuses the same addresses on update", async () => {
    const created = await createWebhook();
    const id = created.body.data.webhook.id;

    const res = await send("patch", `/api/webhooks/${id}`).send({
      url: "http://169.254.169.254/latest/meta-data/",
    });

    expect(res.status).toBe(400);
    const stored = await Webhook.findById(id).lean();
    expect(stored.url).toBe("https://hooks.example.com/wa");
  });

  it("refuses an event name that does not exist", async () => {
    const res = await createWebhook({ events: ["message.sent", "made.up"] });

    expect(res.status).toBe(400);
    expect(res.body.message ?? res.body.error).toMatch(/made\.up/);
  });

  it("refuses an empty event list", async () => {
    const res = await createWebhook({ events: [] });

    expect(res.status).toBe(400);
    expect(await Webhook.countDocuments()).toBe(0);
  });
});

describe("an update writes only what an update may write", () => {
  /**
   * The fields are picked one by one rather than spread, and this is what
   * that buys. A spread would let a request holding a session — not even a
   * confirmed one — replace the signing secret with a value it chose, which
   * is strictly better for an attacker than reading the existing one.
   */
  it("ignores secret, counters and the circuit breaker in the body", async () => {
    const created = await createWebhook();
    const id = created.body.data.webhook.id;
    const before = await Webhook.findById(id).select("+secret").lean();

    const res = await send("patch", `/api/webhooks/${id}`).send({
      name: "Renamed",
      secret: "attacker-chosen",
      secretHint: "aaaa…aaaa",
      deliveredCount: 9999,
      failedCount: 9999,
      consecutiveFailures: 0,
      createdBy: "somebody-else",
    });

    expect(res.status).toBe(200);
    const after = await Webhook.findById(id).select("+secret").lean();
    expect(after.name).toBe("Renamed");
    expect(after.secret).toBe(before.secret);
    expect(after.secretHint).toBe(before.secretHint);
    expect(after.deliveredCount).toBe(0);
    expect(after.failedCount).toBe(0);
    expect(after.createdBy).toBe(before.createdBy);
  });

  /**
   * Re-enabling by hand is also "I have fixed the receiver". Leaving the
   * failure count where it was would switch the endpoint off again on its
   * very next delivery, which reads as the button not working.
   */
  it("clears the circuit breaker when an endpoint is re-enabled", async () => {
    const created = await createWebhook();
    const id = created.body.data.webhook.id;
    await Webhook.updateOne(
      { _id: id },
      {
        $set: {
          enabled: false,
          consecutiveFailures: 20,
          disabledReason: "20 consecutive failures",
        },
      },
    );

    const res = await send("patch", `/api/webhooks/${id}`).send({
      enabled: true,
    });

    expect(res.status).toBe(200);
    expect(res.body.data.webhook.consecutiveFailures).toBe(0);
    expect(res.body.data.webhook.disabledReason).toBeNull();
  });

  it("does not clear it when the endpoint is switched off", async () => {
    const created = await createWebhook();
    const id = created.body.data.webhook.id;
    await Webhook.updateOne({ _id: id }, { $set: { consecutiveFailures: 7 } });

    await send("patch", `/api/webhooks/${id}`).send({ enabled: false });

    const after = await Webhook.findById(id).lean();
    expect(after.consecutiveFailures).toBe(7);
  });

  it("rejects an update that changes nothing", async () => {
    const created = await createWebhook();
    const res = await send(
      "patch",
      `/api/webhooks/${created.body.data.webhook.id}`,
    ).send({});

    expect(res.status).toBe(400);
  });

  it("answers 404 for an id that is not there", async () => {
    const missing = "507f1f77bcf86cd799439011";
    const patched = await send("patch", `/api/webhooks/${missing}`).send({
      name: "Nope",
    });
    const deleted = await send("delete", `/api/webhooks/${missing}`).send();
    const rotated = await send("post", `/api/webhooks/${missing}/secret`).send({
      password: admin.password,
    });

    expect(patched.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(rotated.status).toBe(404);
  });
});

describe("the gate in front of all of it", () => {
  /**
   * `internalOnly` answers 404, not 403 — the internal surface does not
   * confirm that it exists. A test that asserted 403 would pass against a
   * gate that had been removed and replaced by an ordinary router miss.
   */
  it("hides the routes from a request with no X-Requested-With", async () => {
    const res = await agent.get("/api/webhooks");

    expect(res.status).toBe(404);
  });

  it("refuses a state-changing request with no CSRF token", async () => {
    const res = await agent
      .post("/api/webhooks")
      .set(...INTERNAL_HEADER)
      .send({ ...WEBHOOK_BODY, password: admin.password });

    expect(res.status).toBe(403);
    expect(await Webhook.countDocuments()).toBe(0);
  });

  it("refuses everything without a session", async () => {
    const anon = http.newAgent();
    const token = await (async () => {
      const res = await anon.get("/api/auth/csrf").set(...INTERNAL_HEADER);
      const cookies = res.headers["set-cookie"] ?? [];
      return decodeURIComponent(
        cookies
          .map((c) => /(?:^|;\s*)XSRF-TOKEN=([^;]+)/.exec(c)?.[1])
          .find(Boolean),
      );
    })();

    const list = await anon.get("/api/webhooks").set(...INTERNAL_HEADER);
    const create = await anon
      .post("/api/webhooks")
      .set(...INTERNAL_HEADER)
      .set("X-CSRF-Token", token)
      .send(WEBHOOK_BODY);
    const tokens = await anon.get("/api/auth/tokens").set(...INTERNAL_HEADER);

    expect(list.status).toBe(401);
    expect(create.status).toBe(401);
    expect(tokens.status).toBe(401);
  });

  /**
   * The public surface is the one place `X-Requested-With` is deliberately not
   * wanted: it is called by other people's servers, which send neither that
   * header nor a CSRF token.
   */
  it("does not demand the SPA header on /api/v1", async () => {
    const created = await createToken();

    const res = await http
      .newAgent()
      .get("/api/v1/session")
      .set("X-API-Key", created.body.data.token);

    expect(res.status).toBe(200);
  });
});
