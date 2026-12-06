import { generateKeyPairSync } from "node:crypto";
import { PushToken } from "../../src/models/PushToken.js";
import { Settings } from "../../src/models/Settings.js";
import { clearCollections, startMongo } from "./harness.js";

/**
 * Firebase push, from the stored settings to the bytes on the wire.
 *
 * Every bug this feature has ever had was silent, and each was silent in a
 * different way — which is why this runs against a real MongoDB rather than a
 * stubbed settings object:
 *
 *  - `privateKeyEncrypted` is `select: false`, so a plain `findOne()` left it
 *    `undefined` and `loadCredentials()` returned null on every call. Push was
 *    configured, the settings page said "set up · 2 devices registered", and
 *    not one message had ever left the server. A test with a hand-made
 *    settings object cannot catch that; only a real projection can.
 *  - `fcm_options.link` must be an absolute **https** URL. Sent `/queue`, FCM
 *    rejects the whole message with a 400 that only ever reached a log line.
 *
 * `fetch` is the one thing replaced, because it is the provider boundary. The
 * service-account key is a real RSA key generated here, so the assertion is
 * genuinely signed and `signAssertion` runs for real — a fake key would make
 * `crypto.createSign(...).sign()` throw and the test would be proving nothing.
 */

let mongo;
let push;
let encryptSecret;
let calls = [];
/** `[predicate, responder]`, first match wins. */
let routes = [];
const originalFetch = globalThis.fetch;

/** A real service-account key pair, generated once for the file. */
const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

function googleUrl(url) {
  try {
    return new URL(String(url));
  } catch {
    return null;
  }
}

const IS = {
  token: (url) => {
    const parsed = googleUrl(url);
    return (
      parsed?.hostname === "oauth2.googleapis.com" &&
      parsed.pathname === "/token"
    );
  },
  send: (url) => googleUrl(url)?.hostname === "fcm.googleapis.com",
};

const reply = (body, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

beforeAll(async () => {
  mongo = await startMongo();
  push = await import("../../src/services/pushFcm.js");
  ({ encryptSecret } = await import("../../src/lib/secretCrypto.js"));
}, 120_000);

afterAll(async () => {
  globalThis.fetch = originalFetch;
  await mongo?.stop();
});

beforeEach(async () => {
  await clearCollections();
  calls = [];
  routes = [];
  // The access token is cached in module scope for an hour, which is correct
  // in production and would make every test after the first assert nothing
  // about authentication.
  push.resetPushAuth();
  globalThis.fetch = async (url, options = {}) => {
    const href = String(url);
    // The token request posts `URLSearchParams` and the send posts JSON, so
    // the body is decoded per request rather than parsed unconditionally — an
    // unguarded `JSON.parse` here throws inside the recorder, `pushToBrowsers`
    // swallows it as a provider failure, and every assertion sees zero calls.
    let body = null;
    if (typeof options.body === "string") {
      try {
        body = JSON.parse(options.body);
      } catch {
        body = null;
      }
    }
    calls.push({ url: href, options, body });
    const match = routes.find(([matches]) => matches(href));
    if (!match) throw new Error(`No route for ${href}`);
    return match[1](href, options);
  };
  route(IS.token, async () =>
    reply({ access_token: "ya29.fcm-access", expires_in: 3600 }),
  );
});

const route = (predicate, responder) => routes.push([predicate, responder]);
const sends = () => calls.filter((call) => IS.send(call.url));

/** Configure push the way the settings page does. */
async function configurePush(overrides = {}) {
  await Settings.findOneAndUpdate(
    { key: "default" },
    {
      $set: {
        "push.fcm": {
          enabled: true,
          projectId: "leviro-relay-demo",
          clientEmail: "pusher@leviro-relay-demo.iam.gserviceaccount.com",
          privateKeyEncrypted: encryptSecret(
            privateKey,
            push.FCM_SECRET_PURPOSE,
          ),
          ...overrides,
        },
      },
    },
    { upsert: true },
  );
}

/** Register N browsers. */
async function registerTokens(...tokens) {
  await PushToken.insertMany(
    tokens.map((token) => ({ token, userAgent: "test" })),
  );
}

const NOTIFICATION = {
  title: "Campaign finished",
  body: "Autumn promo — 4,812 delivered.",
  link: "/campaign",
  type: "campaign.completed",
};

describe("when push is not usable", () => {
  test("an unconfigured install sends nothing and says it skipped", async () => {
    await registerTokens("device-a");
    await expect(push.pushToBrowsers(NOTIFICATION)).resolves.toEqual({
      sent: 0,
      skipped: true,
    });
    expect(calls).toHaveLength(0);
  });

  test("configured but disabled is the same as unconfigured", async () => {
    await configurePush({ enabled: false });
    await registerTokens("device-a");

    expect(await push.isPushConfigured()).toBe(false);
    expect((await push.pushToBrowsers(NOTIFICATION)).skipped).toBe(true);
  });

  test("a key that cannot be decrypted disables push rather than crashing", async () => {
    // What a changed `SESSION_SECRET` looks like. Reporting "configured" over
    // a key nobody can read is how this feature stayed broken and believed.
    await configurePush({ privateKeyEncrypted: "not-real-ciphertext" });
    await registerTokens("device-a");

    expect(await push.isPushConfigured()).toBe(false);
    expect((await push.pushToBrowsers(NOTIFICATION)).skipped).toBe(true);
    expect(calls).toHaveLength(0);
  });

  test("configured with nothing registered costs no request", async () => {
    await configurePush();
    expect((await push.pushToBrowsers(NOTIFICATION)).skipped).toBe(true);
    expect(calls).toHaveLength(0);
  });

  test("a configured install reads the key through its own projection", async () => {
    // The original defect, asserted directly: `privateKeyEncrypted` is
    // `select: false`, so the read has to name it. A generic `getSettings()`
    // helper leaves it undefined and this returns false forever.
    await configurePush();
    expect(await push.isPushConfigured()).toBe(true);
  });
});

describe("what FCM receives", () => {
  beforeEach(async () => {
    await configurePush();
  });

  test("a data-only message, so the service worker renders it", async () => {
    // Not a `notification` block: rendering in the worker is what puts the
    // app's own icon and name on every push instead of the browser's default.
    await registerTokens("device-a");
    route(IS.send, async () => reply({ name: "projects/x/messages/1" }));

    await push.pushToBrowsers(NOTIFICATION);

    expect(sends()).toHaveLength(1);
    const { message } = sends()[0].body;
    expect(message.notification).toBeUndefined();
    expect(message).toMatchObject({
      token: "device-a",
      data: {
        title: "Campaign finished",
        body: "Autumn promo — 4,812 delivered.",
        link: "/campaign",
        type: "campaign.completed",
      },
    });
  });

  test("every data value is a string, because FCM rejects anything else", async () => {
    await registerTokens("device-a");
    route(IS.send, async () => reply({ name: "ok" }));

    await push.pushToBrowsers({ title: "T", body: "B", type: "x" });

    const { data } = sends()[0].body.message;
    for (const value of Object.values(data)) {
      expect(typeof value).toBe("string");
    }
    // A missing link still travels as the dashboard rather than "undefined".
    expect(data.link).toBe("/");
  });

  test("the project id from settings addresses the endpoint", async () => {
    await registerTokens("device-a");
    route(IS.send, async () => reply({ name: "ok" }));

    await push.pushToBrowsers(NOTIFICATION);
    expect(sends()[0].url).toBe(
      "https://fcm.googleapis.com/v1/projects/leviro-relay-demo/messages:send",
    );
  });

  test("`fcm_options.link` is omitted unless it resolves to https", async () => {
    // The second silent killer: FCM rejects the *whole message* with a 400
    // when this field is not an absolute https URL, and push is
    // fire-and-forget, so the rejection only ever reached a log line. The
    // relative link still travels in `data.link`, which is what the worker
    // reads on click.
    await registerTokens("device-a");
    route(IS.send, async () => reply({ name: "ok" }));

    await push.pushToBrowsers(NOTIFICATION);

    const { webpush } = sends()[0].body.message;
    expect(webpush.headers).toEqual({ Urgency: "high", TTL: "3600" });
    // The test config's `appBaseUrl` is http://localhost, so there is no valid
    // value — and the field must be absent rather than present and invalid.
    expect(webpush.fcmOptions).toBeUndefined();
    expect(sends()[0].body.message.data.link).toBe("/campaign");
  });

  test("the bearer token is the one the assertion bought", async () => {
    await registerTokens("device-a");
    route(IS.send, async () => reply({ name: "ok" }));

    await push.pushToBrowsers(NOTIFICATION);
    expect(sends()[0].options.headers.Authorization).toBe(
      "Bearer ya29.fcm-access",
    );
  });

  test("one token request serves every recipient", async () => {
    // Access tokens last an hour. Re-minting one per device would be an RSA
    // signature and a round trip for each browser on every notification.
    await registerTokens("device-a", "device-b", "device-c");
    route(IS.send, async () => reply({ name: "ok" }));

    await push.pushToBrowsers(NOTIFICATION);

    expect(calls.filter((call) => IS.token(call.url))).toHaveLength(1);
    expect(sends()).toHaveLength(3);
    expect(sends().map((call) => call.body.message.token)).toEqual([
      "device-a",
      "device-b",
      "device-c",
    ]);
  });

  test("the assertion is a real signed JWT for the configured account", async () => {
    await registerTokens("device-a");
    route(IS.send, async () => reply({ name: "ok" }));

    await push.pushToBrowsers(NOTIFICATION);

    const form = new URLSearchParams(
      calls.find((call) => IS.token(call.url)).options.body.toString(),
    );
    expect(form.get("grant_type")).toBe(
      "urn:ietf:params:oauth:grant-type:jwt-bearer",
    );
    const [header, claims, signature] = form.get("assertion").split(".");
    expect(signature).toBeTruthy();
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({
      alg: "RS256",
      typ: "JWT",
    });
    expect(
      JSON.parse(Buffer.from(claims, "base64url").toString()),
    ).toMatchObject({
      iss: "pusher@leviro-relay-demo.iam.gserviceaccount.com",
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
    });
  });
});

describe("what happens when a send is refused", () => {
  beforeEach(async () => {
    await configurePush();
  });

  /** FCM's error envelope for a given status and errorCode. */
  const rejection = (status, errorCode) =>
    reply(
      {
        error: {
          status: "INVALID_ARGUMENT",
          message: "Request contains an invalid argument.",
          details: [{ errorCode }],
        },
      },
      status,
    );

  test("a dead registration is deleted, not retried for ever", async () => {
    // 404 and 403 mean the browser dropped it — cleared storage, uninstalled
    // the PWA. Kept, every later notification pays for a request that cannot
    // succeed, and the settings page keeps counting a device that is gone.
    await registerTokens("alive", "gone");
    route(IS.send, async (_url, options) =>
      JSON.parse(options.body).message.token === "gone"
        ? rejection(404, "UNREGISTERED")
        : reply({ name: "ok" }),
    );

    const result = await push.pushToBrowsers(NOTIFICATION);

    expect(result.sent).toBe(1);
    expect(result.tokens).toBe(2);
    const left = await PushToken.find({}, { token: 1 }).lean();
    expect(left.map((row) => row.token)).toEqual(["alive"]);
  });

  test("a 403 is treated the same way", async () => {
    await registerTokens("revoked");
    route(IS.send, async () => rejection(403, "SENDER_ID_MISMATCH"));

    await push.pushToBrowsers(NOTIFICATION);
    expect(await PushToken.countDocuments()).toBe(0);
  });

  test("a transient failure keeps the registration", async () => {
    // A 503 is Firebase having a bad minute. Deleting the token would turn one
    // outage into a permanent loss of every device.
    await registerTokens("device-a");
    route(IS.send, async () => rejection(503, "UNAVAILABLE"));

    const result = await push.pushToBrowsers(NOTIFICATION);

    expect(result.sent).toBe(0);
    expect(result.failures).toEqual([{ status: 503, reason: "UNAVAILABLE" }]);
    expect(await PushToken.countDocuments()).toBe(1);
  });

  test("a 500 keeps it too", async () => {
    await registerTokens("device-a");
    route(IS.send, async () => rejection(500, "INTERNAL"));

    await push.pushToBrowsers(NOTIFICATION);
    expect(await PushToken.countDocuments()).toBe(1);
  });

  test("Google's own errorCode is what is reported", async () => {
    // "the registration token is not a valid FCM registration token" and
    // "Requested entity was not found" send the operator to two completely
    // different places; "HTTP 400" sends them nowhere.
    await registerTokens("device-a");
    route(IS.send, async () => rejection(400, "INVALID_ARGUMENT"));

    const result = await push.pushToBrowsers(NOTIFICATION);
    expect(result.failures[0].reason).toBe("INVALID_ARGUMENT");
  });

  test("a response with no detail at all still names the status", async () => {
    await registerTokens("device-a");
    route(IS.send, async () => ({
      ok: false,
      status: 502,
      json: async () => {
        throw new SyntaxError("not json");
      },
    }));

    const result = await push.pushToBrowsers(NOTIFICATION);
    expect(result.failures[0]).toEqual({ status: 502, reason: "HTTP 502" });
  });

  test("one refusal does not stop the others", async () => {
    await registerTokens("bad", "good-1", "good-2");
    route(IS.send, async (_url, options) =>
      JSON.parse(options.body).message.token === "bad"
        ? rejection(400, "INVALID_ARGUMENT")
        : reply({ name: "ok" }),
    );

    const result = await push.pushToBrowsers(NOTIFICATION);
    expect(result.sent).toBe(2);
    expect(result.failures).toHaveLength(1);
  });

  test("authentication failing never throws at the caller", async () => {
    // Push is the optional half of a notification that has already been stored
    // and broadcast. A Firebase outage must not fail the send that triggered
    // it — the same rule the webhook and mirroring paths follow.
    await registerTokens("device-a");
    routes = [];
    route(IS.token, async () =>
      reply({ error: "invalid_grant", error_description: "Invalid JWT" }, 400),
    );

    await expect(push.pushToBrowsers(NOTIFICATION)).resolves.toMatchObject({
      sent: 0,
      skipped: true,
    });
  });

  test("a network failure never throws either", async () => {
    await registerTokens("device-a");
    globalThis.fetch = async () => {
      throw new TypeError("fetch failed");
    };

    await expect(push.pushToBrowsers(NOTIFICATION)).resolves.toMatchObject({
      sent: 0,
      skipped: true,
    });
  });
});

describe("the private key never leaves", () => {
  beforeEach(async () => {
    await configurePush();
    await registerTokens("device-a");
  });

  test("not in the test endpoint's report", async () => {
    // The one path that reports a result to the operator's browser, which
    // makes it the one path where a leak would be visible to whoever is
    // looking at the settings page.
    route(IS.send, async () => reply({ name: "ok" }));

    const report = await push.sendTestPush();
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("PRIVATE KEY");
    expect(serialized).not.toContain("ya29.fcm-access");
    expect(serialized).not.toContain("gserviceaccount");
  });

  test("not stored in the clear", async () => {
    const stored = await Settings.findOne({ key: "default" })
      .select("+push.fcm.privateKeyEncrypted")
      .lean();
    expect(stored.push.fcm.privateKeyEncrypted).not.toContain("PRIVATE KEY");
  });
});

describe("the test push", () => {
  test("reports the counts an operator needs to diagnose a silent setup", async () => {
    // Without this, a misconfiguration is indistinguishable from a working
    // one: every other push call is deliberately silent.
    await configurePush();
    await registerTokens("device-a", "device-b");
    route(IS.send, async (_url, options) =>
      JSON.parse(options.body).message.token === "device-b"
        ? reply({ error: { details: [{ errorCode: "UNREGISTERED" }] } }, 404)
        : reply({ name: "ok" }),
    );

    await expect(push.sendTestPush()).resolves.toMatchObject({
      configured: true,
      tokens: 2,
      sent: 1,
      failures: [{ status: 404, reason: "UNREGISTERED" }],
    });
  });

  test("says plainly when push is not configured", async () => {
    await expect(push.sendTestPush()).resolves.toEqual({
      configured: false,
      tokens: 0,
      sent: 0,
      failures: [],
    });
  });
});

describe("what the test endpoint may say out loud", () => {
  /**
   * `sendTestPush` is the one push path whose result reaches a browser, and it
   * carries `error` — whatever `pushToBrowsers` caught. Every other 5xx in
   * this app goes through `sendError`, which replaces an internal message with
   * a generic one in production precisely because controllers pass
   * `error.message` through as a string and nothing else distinguishes a
   * driver message from deliberate copy. Riding out on the *success* envelope,
   * this one skipped that.
   *
   * `clientSafeMessage` is exported for exactly this reuse; the assertions
   * below are its rule, applied here.
   */
  test("an infrastructure failure is not relayed verbatim", async () => {
    const { clientSafeMessage } = await import(
      "../../src/lib/responseHelpers.js"
    );
    // The shapes `describeError` exists to catch: a driver's connection error
    // names the host and port it could not reach.
    const leaky = "connect ECONNREFUSED 10.0.3.14:27017";
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      expect(clientSafeMessage(leaky)).not.toContain("10.0.3.14");
      expect(clientSafeMessage(leaky)).not.toContain("ECONNREFUSED");
    } finally {
      process.env.NODE_ENV = previous;
    }
  });

  test("the reported error goes through the same filter as every other one", async () => {
    await configurePush();
    await registerTokens("device-a");
    globalThis.fetch = async () => {
      throw new Error("connect ECONNREFUSED 10.0.3.14:27017");
    };

    const { testPush } = await import(
      "../../src/controllers/notificationsController.js"
    );
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    let payload = null;
    const res = {
      status() {
        return this;
      },
      json(body) {
        payload = body;
        return this;
      },
    };
    try {
      await testPush({}, res);
    } finally {
      process.env.NODE_ENV = previous;
    }

    expect(payload.success).toBe(true);
    expect(payload.data.configured).toBe(true);
    expect(JSON.stringify(payload)).not.toContain("10.0.3.14");
    expect(JSON.stringify(payload)).not.toContain("ECONNREFUSED");
  });
});
