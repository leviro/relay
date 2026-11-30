import { BackupDestination } from "../../src/models/BackupDestination.js";
import { clearCollections, ensureIndexes, startRedis } from "./harness.js";
import {
  browser,
  createAdmin,
  INTERNAL_HEADER,
  login,
  startHttpApp,
} from "./httpHarness.js";

/**
 * The backup destination routes, and the one route in this app that a browser
 * reaches by redirect from somebody else's site.
 *
 * Two things here are worth an HTTP test rather than a service-level one, and
 * both are properties of *where the route is mounted* — invisible to any test
 * that calls the controller directly:
 *
 * 1. **The Google callback is ahead of `internalOnly`.** Google sends the
 *    operator's browser to `/api/backups/oauth/google/callback` as a top-level
 *    navigation, which cannot carry `X-Requested-With`. Move that mount below
 *    the gate — an easy thing to do while tidying `app.js`, since every other
 *    `/api/*` router is below it — and Drive authorisation answers 404 with no
 *    error anywhere. The operator sees "authorization failed" and nothing
 *    explains it.
 * 2. **It is still behind `requireAuth`.** Being ahead of one gate is not
 *    being ahead of both. Without the session check, anyone who can make the
 *    operator's browser follow a link could hand this installation a refresh
 *    token for *their* Drive, and every subsequent backup — the whole
 *    database, including the paired WhatsApp session — would upload to it.
 *
 * Google itself is doubled at `globalThis.fetch`, which is where
 * `googleDrive.js` makes its calls. Nothing in this file reaches the network.
 */

let http;
let redis;
let agent;
let admin;
let send;
let realFetch;
/** Every request the code made to Google, newest last. */
let googleCalls;
/** What the next token exchange answers with. */
let tokenResponse;

beforeAll(async () => {
  // Redis before anything imports `config/redis.js`: `createDestination`
  // arms a repeatable job scheduler, and `POST /:id/run` enqueues one.
  redis = await startRedis();
  process.env.REDIS_HOST = "127.0.0.1";
  process.env.REDIS_PORT = String(redis.port);

  http = await startHttpApp();
  await ensureIndexes(BackupDestination);

  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    const href = String(url);
    googleCalls.push({ url: href, body: String(options.body ?? "") });
    return new Response(JSON.stringify(tokenResponse.body), {
      status: tokenResponse.status,
      headers: { "Content-Type": "application/json" },
    });
  };
}, 120_000);

afterAll(async () => {
  globalThis.fetch = realFetch;
  await http?.stop();
  await redis?.stop();
});

beforeEach(async () => {
  await clearCollections();
  // Redis outlives a `clearCollections()`, so a job queued by the previous
  // test is still there — and "queued nothing" is exactly what one of these
  // asserts.
  const { backupQueue } = await import("../../src/queues/backupQueue.js");
  await backupQueue.obliterate({ force: true });
  googleCalls = [];
  tokenResponse = { status: 200, body: { refresh_token: "1//refresh-abc" } };
  agent = http.newAgent();
  admin = await createAdmin();
  await login(agent, admin);
  send = await browser(agent);
});

const S3_BODY = {
  name: "Nightly to S3",
  provider: "s3",
  credentials: {
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    bucket: "wa-backups",
    region: "eu-central-1",
  },
};

const DRIVE_BODY = {
  name: "Nightly to Drive",
  provider: "gdrive",
  credentials: {
    clientId: "1234.apps.googleusercontent.com",
    clientSecret: "GOCSPX-a-real-looking-secret",
  },
};

async function createDestination(body) {
  return send("post", "/api/backups").send(body);
}

describe("credentials go in and never come back", () => {
  it("stores a secret encrypted and returns only a hint", async () => {
    const res = await createDestination(S3_BODY);

    expect(res.status).toBe(200);
    const { destination } = res.body.data;
    // Non-secret fields in full, so a wrong bucket name is something the
    // operator can see rather than guess at.
    expect(destination.credentialHints.bucket).toBe("wa-backups");
    expect(destination.credentialHints.region).toBe("eu-central-1");
    // Secrets four-and-four.
    expect(destination.credentialHints.secretAccessKey).toBe("wJal…EKEY");
    expect(destination).not.toHaveProperty("credentials");

    const text = JSON.stringify(res.body);
    expect(text).not.toContain(S3_BODY.credentials.secretAccessKey);
    expect(text).not.toContain(S3_BODY.credentials.accessKeyId);

    // At rest it is ciphertext, not the value that was posted.
    const stored = await BackupDestination.findById(destination.id)
      .select("+credentials")
      .lean();
    // `.lean()` hands back a plain object rather than the schema's Map.
    expect(stored.credentials.secretAccessKey).not.toContain("wJalrXUtnFEMI");
    expect(stored.credentials.secretAccessKey).toEqual(expect.any(String));
  });

  it("keeps the secret out of the list and the update response", async () => {
    const created = await createDestination(S3_BODY);
    const id = created.body.data.destination.id;

    const list = await send("get", "/api/backups").send();
    const updated = await send("put", `/api/backups/${id}`).send({
      name: "Renamed",
      provider: "s3",
      credentials: { bucket: "wa-backups-2" },
    });

    for (const res of [list, updated]) {
      const text = JSON.stringify(res.body);
      expect(text).not.toContain(S3_BODY.credentials.secretAccessKey);
      expect(text).not.toContain('credentials":{"accessKeyId');
    }
    // A blank secret field means "keep the stored one" — the hint is proof it
    // survived a save that did not re-send it.
    expect(updated.body.data.destination.credentialHints.secretAccessKey).toBe(
      "wJal…EKEY",
    );
    expect(updated.body.data.destination.credentialHints.bucket).toBe(
      "wa-backups-2",
    );
  });

  it("refuses a provider it does not know", async () => {
    const res = await createDestination({
      ...S3_BODY,
      provider: "dropbox",
    });

    expect(res.status).toBe(400);
    expect(await BackupDestination.countDocuments()).toBe(0);
  });

  it("refuses a destination with no name", async () => {
    const res = await createDestination({ ...S3_BODY, name: "   " });

    expect(res.status).toBe(400);
    expect(await BackupDestination.countDocuments()).toBe(0);
  });

  /**
   * `pickCredentials` copies a fixed field list per provider, so a body naming
   * something else contributes nothing. Worth asserting because the failure is
   * silent in the other direction: an unfiltered merge would store whatever
   * was posted and hand it to the S3 signer.
   */
  it("ignores credential fields the provider does not have", async () => {
    const res = await createDestination({
      ...S3_BODY,
      credentials: {
        ...S3_BODY.credentials,
        refreshToken: "not-an-s3-field",
        __proto__polluted: "no",
      },
    });

    expect(res.status).toBe(200);
    expect(res.body.data.destination.credentialHints).not.toHaveProperty(
      "refreshToken",
    );
  });
});

describe("the private-endpoint opt-in", () => {
  it("stores the opt-in with the credentials and shows it back in the hints", async () => {
    const res = await createDestination({
      ...S3_BODY,
      credentials: { ...S3_BODY.credentials, allowPrivateEndpoint: true },
    });

    expect(res.status).toBe(200);
    const { destination } = res.body.data;
    // Not a secret, so it comes back in full — the UI reads this to set the
    // checkbox when the destination is edited.
    expect(destination.credentialHints.allowPrivateEndpoint).toBe("true");
    expect(destination).not.toHaveProperty("credentials");

    // At rest it round-trips through the encrypted credential map, like the
    // bucket and the region — a flag that did not survive the round trip
    // would silently re-lock a MinIO destination on every restart.
    const { decryptSecretMap } = await import("../../src/lib/secretCrypto.js");
    const { CREDENTIAL_PURPOSE } = await import(
      "../../src/services/backups.js"
    );
    const stored = await BackupDestination.findById(destination.id)
      .select("+credentials")
      .lean();
    expect(
      decryptSecretMap(stored.credentials, CREDENTIAL_PURPOSE)
        .allowPrivateEndpoint,
    ).toBe("true");
  });

  it("turns the opt-in off again on update", async () => {
    const created = await createDestination({
      ...S3_BODY,
      credentials: { ...S3_BODY.credentials, allowPrivateEndpoint: true },
    });
    const id = created.body.data.destination.id;

    const updated = await send("put", `/api/backups/${id}`).send({
      provider: "s3",
      credentials: { allowPrivateEndpoint: false },
    });

    expect(updated.status).toBe(200);
    expect(
      updated.body.data.destination.credentialHints.allowPrivateEndpoint,
    ).toBe("false");
  });

  it("refuses a region that bends the endpoint hostname", async () => {
    const res = await createDestination({
      ...S3_BODY,
      credentials: {
        ...S3_BODY.credentials,
        region: "eu-central-1/../../x",
      },
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid S3 region/);
    expect(await BackupDestination.countDocuments()).toBe(0);
  });
});

describe("the Google OAuth round trip", () => {
  async function driveDestination() {
    const created = await createDestination(DRIVE_BODY);
    return created.body.data.destination.id;
  }

  it("hands back a consent URL carrying the destination as state", async () => {
    const id = await driveDestination();

    const res = await send("post", `/api/backups/${id}/oauth/google`).send({});

    expect(res.status).toBe(200);
    const url = new URL(res.body.data.url);
    expect(url.origin + url.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(url.searchParams.get("state")).toBe(id);
    expect(url.searchParams.get("client_id")).toBe(
      DRIVE_BODY.credentials.clientId,
    );
    // Offline + consent, or Google returns an access token and no refresh
    // token, and the destination works until the hour is up.
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
  });

  it("refuses to start without a stored client", async () => {
    const created = await createDestination({
      ...DRIVE_BODY,
      credentials: {},
    });

    const res = await send(
      "post",
      `/api/backups/${created.body.data.destination.id}/oauth/google`,
    ).send({});

    expect(res.status).toBe(400);
  });

  /**
   * The mount-position test. A top-level navigation from accounts.google.com
   * carries no `X-Requested-With` and no CSRF token — only the session cookie
   * the browser already had.
   */
  it("accepts the callback without the SPA header", async () => {
    const id = await driveDestination();

    const res = await agent.get(
      `/api/backups/oauth/google/callback?code=one-time&state=${id}`,
    );

    expect(res.status).toBe(200);
    expect(res.type).toBe("text/html");
    expect(res.text).toContain("Google Drive connected");

    // The refresh token — the long-lived half — is what was exchanged for and
    // what is now stored.
    const stored = await BackupDestination.findById(id).lean();
    expect(stored.credentialHints.refreshToken).toBe("1//r…-abc");
    expect(googleCalls).toHaveLength(1);
    expect(googleCalls[0].url).toBe("https://oauth2.googleapis.com/token");
    expect(googleCalls[0].body).toContain("code=one-time");
    expect(googleCalls[0].body).toContain("grant_type=authorization_code");
  });

  /**
   * Ahead of `internalOnly` is not ahead of `requireAuth`. Without this, a
   * link the operator never clicked could point this installation's backups at
   * an attacker's Drive.
   */
  it("refuses the callback with no session", async () => {
    const id = await driveDestination();

    const res = await http
      .newAgent()
      .get(`/api/backups/oauth/google/callback?code=one-time&state=${id}`);

    expect(res.status).toBe(401);
    expect(googleCalls).toHaveLength(0);
    const stored = await BackupDestination.findById(id).lean();
    expect(stored.credentialHints.refreshToken).toBeUndefined();
  });

  it("reports Google's own refusal as a page, not a 500", async () => {
    const id = await driveDestination();

    const res = await agent.get(
      `/api/backups/oauth/google/callback?error=access_denied&state=${id}`,
    );

    expect(res.status).toBe(400);
    expect(res.text).toContain("Authorization failed");
    expect(res.text).toContain("access_denied");
    expect(googleCalls).toHaveLength(0);
  });

  it("refuses a state that names no destination here", async () => {
    await driveDestination();

    const res = await agent.get(
      "/api/backups/oauth/google/callback?code=one-time&state=507f1f77bcf86cd799439011",
    );

    expect(res.status).toBe(400);
    expect(googleCalls).toHaveLength(0);
  });

  it("reports a failed exchange without echoing the response body", async () => {
    const id = await driveDestination();
    tokenResponse = {
      status: 400,
      body: { error: "invalid_grant", error_description: "Bad Request" },
    };

    const res = await agent.get(
      `/api/backups/oauth/google/callback?code=stale&state=${id}`,
    );

    expect(res.status).toBe(400);
    expect(res.text).toContain("Authorization failed");
    const stored = await BackupDestination.findById(id).lean();
    expect(stored.credentialHints.refreshToken).toBeUndefined();
  });

  /**
   * The result page interpolates an error message into HTML. It is the only
   * HTML this app builds by hand, and the message can come from Google.
   */
  it("escapes what it prints into the result page", async () => {
    const id = await driveDestination();

    const res = await agent.get(
      `/api/backups/oauth/google/callback?error=${encodeURIComponent(
        "<script>alert(1)</script>",
      )}&state=${id}`,
    );

    expect(res.status).toBe(400);
    expect(res.text).not.toContain("<script>alert(1)</script>");
    expect(res.text).toContain("&lt;script&gt;");
  });
});

describe("running and removing a destination", () => {
  it("queues a run for a destination that exists", async () => {
    const created = await createDestination(S3_BODY);
    const id = created.body.data.destination.id;

    const res = await send("post", `/api/backups/${id}/run`).send({});

    expect(res.status).toBe(200);
    expect(res.body.data.queued).toBe(true);

    const { backupQueue } = await import("../../src/queues/backupQueue.js");
    const waiting = await backupQueue.getJobs(["waiting", "delayed", "active"]);
    expect(waiting.map((job) => job.data.destinationId)).toContain(id);
  });

  /**
   * The existence check is the point: `enqueueBackupNow` would happily queue a
   * job for an id nobody has, and the failure would surface minutes later on
   * the worker as a run that errored, rather than immediately as a 404.
   */
  it("answers 404 rather than queueing a run for an id that is gone", async () => {
    const res = await send(
      "post",
      "/api/backups/507f1f77bcf86cd799439011/run",
    ).send({});

    expect(res.status).toBe(404);
    const { backupQueue } = await import("../../src/queues/backupQueue.js");
    const waiting = await backupQueue.getJobs(["waiting", "delayed", "active"]);
    expect(waiting).toHaveLength(0);
  });

  it("deletes a destination and refuses a second delete", async () => {
    const created = await createDestination(S3_BODY);
    const id = created.body.data.destination.id;

    const first = await send("delete", `/api/backups/${id}`).send();
    const second = await send("delete", `/api/backups/${id}`).send();

    expect(first.status).toBe(200);
    expect(second.status).toBe(400);
    expect(await BackupDestination.countDocuments()).toBe(0);
  });

  it("caps how many runs one request can ask for", async () => {
    const res = await send("get", "/api/backups/runs?limit=100000").send();

    expect(res.status).toBe(200);
    expect(res.body.data.runs).toEqual([]);
  });

  /**
   * `/runs` is declared before `/:id`, so the literal wins. Reverse them and
   * this answers 400 from `handleTestDestination`'s id lookup instead.
   */
  it("reads /runs as a route, not as an id", async () => {
    const res = await send("get", "/api/backups/runs").send();

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty("runs");
  });
});

describe("the gate in front of the backup routes", () => {
  it("hides them from a request with no X-Requested-With", async () => {
    const res = await agent.get("/api/backups");

    expect(res.status).toBe(404);
  });

  it("refuses them without a session", async () => {
    const res = await http
      .newAgent()
      .get("/api/backups")
      .set(...INTERNAL_HEADER);

    expect(res.status).toBe(401);
  });

  it("refuses a create with no CSRF token", async () => {
    const res = await agent
      .post("/api/backups")
      .set(...INTERNAL_HEADER)
      .send(S3_BODY);

    expect(res.status).toBe(403);
    expect(await BackupDestination.countDocuments()).toBe(0);
  });
});
