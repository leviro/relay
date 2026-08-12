import { jest } from "@jest/globals";

/**
 * What the audit collection is allowed to contain.
 *
 * The old scrubber matched a handful of exact key names two levels deep, so
 * `currentPassword`, `botToken`, `clientSecret` and `privateKey` — the four
 * fields the controllers actually post — all reached MongoDB in the clear.
 * The DTO hid them on the way out, which is why nobody noticed: the page
 * looked right and the database did not.
 *
 * So these tests assert against the argument handed to `AuditLog.create`, not
 * against a rendered DTO. Anything that survives to that call is on disk, in
 * every dump and in every backup archive.
 */

const create = jest.fn(async () => ({}));

jest.unstable_mockModule("mongoose", () => {
  class Schema {
    constructor(definition, options) {
      this.definition = definition;
      this.options = options;
    }
    index() {}
  }
  Schema.Types = { Mixed: "Mixed", ObjectId: "ObjectId" };
  return { default: { Schema, model: () => ({ create }) } };
});

const { writeAudit } = await import("../src/models/AuditLog.js");
const { redactSecrets, redactUrlSecrets, isSecretKey } = await import(
  "../src/lib/redactSecrets.js"
);

/** The document `writeAudit` would have inserted. */
async function written(entry) {
  create.mockClear();
  await writeAudit(entry);
  expect(create).toHaveBeenCalledTimes(1);
  return create.mock.calls[0][0];
}

describe("nothing secret reaches the collection", () => {
  test("every field name the controllers actually post is redacted", async () => {
    const doc = await written({
      action: "post:/api/auth/change-password",
      details: {
        body: {
          currentPassword: "hunter2",
          newPassword: "correct horse",
          botToken: "123456:AAF-real-telegram-token",
          clientSecret: "GOCSPX-real-google-secret",
          privateKey: "-----BEGIN PRIVATE KEY-----",
          apiKey: "wask_live_deadbeef",
        },
      },
    });

    const serialized = JSON.stringify(doc);
    for (const secret of [
      "hunter2",
      "correct horse",
      "AAF-real-telegram-token",
      "GOCSPX-real-google-secret",
      "BEGIN PRIVATE KEY",
      "wask_live_deadbeef",
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });

  test("depth is not a way out", async () => {
    // The old scrubber gave up at two levels and copied the rest verbatim, so
    // a destination's credentials — which are nested exactly this deep —
    // were stored in full.
    const doc = await written({
      action: "post:/api/backups/destinations",
      details: {
        body: {
          destination: {
            config: { s3: { secretAccessKey: "AKIA-real-secret" } },
          },
        },
      },
    });

    expect(JSON.stringify(doc)).not.toContain("AKIA-real-secret");
  });

  test("an array is walked, not skipped", async () => {
    const doc = await written({
      details: { keys: [{ token: "t-one" }, { token: "t-two" }] },
    });
    expect(JSON.stringify(doc)).not.toContain("t-one");
    expect(JSON.stringify(doc)).not.toContain("t-two");
  });

  test("a secret in the query string is redacted in `url` too", async () => {
    // `details.query` was scrubbed while the raw `url` sat next to it.
    const doc = await written({
      url: "/api/backups/oauth/callback?code=4/real-oauth-code&state=abc",
    });
    expect(doc.url).not.toContain("4/real-oauth-code");
    expect(doc.url).toContain("state=abc");
  });

  test("a URL with no query string is left exactly as it was", async () => {
    const doc = await written({ url: "/api/campaign/68b0c1f2/pause" });
    expect(doc.url).toBe("/api/campaign/68b0c1f2/pause");
  });

  test("what is not a credential still gets recorded", async () => {
    const doc = await written({
      details: { body: { name: "August blast", recipients: 412 } },
    });
    expect(doc.details.body).toEqual({ name: "August blast", recipients: 412 });
  });

  test("a `details` a caller never set is an object, not undefined", async () => {
    const doc = await written({ action: "worker.start" });
    expect(doc.details).toEqual({});
  });
});

describe("the redactor itself", () => {
  test("matching is on substrings and ignores case", () => {
    for (const key of [
      "password",
      "currentPassword",
      "PASSWD",
      "botToken",
      "clientSecret",
      "privateKeyEncrypted",
      "keyHash",
      "Authorization",
      "sessionId",
    ]) {
      expect(isSecretKey(key)).toBe(true);
    }
    for (const key of ["name", "recipients", "campaignId", "status"]) {
      expect(isSecretKey(key)).toBe(false);
    }
  });

  test("a prototype-polluting key is dropped rather than stored", () => {
    const hostile = JSON.parse('{"__proto__": {"isAdmin": true}, "ok": 1}');
    const safe = redactSecrets(hostile);
    expect(Object.hasOwn(safe, "__proto__")).toBe(false);
    expect(safe.ok).toBe(1);
    expect({}.isAdmin).toBeUndefined();
  });

  test("a long array is summarized, not copied", () => {
    // A campaign body carries up to 5,000 recipients and the collection is
    // capped at 50 MB; one such request would evict a slice of the history.
    const safe = redactSecrets({
      recipients: Array.from({ length: 5000 }, (_, i) => `2010000000${i}`),
    });
    expect(safe.recipients.length).toBeLessThan(30);
    expect(safe.recipients.at(-1)).toMatch(/more$/);
  });

  test("a very long string is truncated rather than stored whole", () => {
    const safe = redactSecrets({ note: "x".repeat(2000) });
    expect(safe.note.length).toBeLessThan(600);
  });

  test("below the depth limit the value is dropped, never passed through", () => {
    let deep = { secretAccessKey: "AKIA-real-secret" };
    for (let i = 0; i < 12; i++) deep = { nested: deep };
    expect(JSON.stringify(redactSecrets(deep))).not.toContain(
      "AKIA-real-secret",
    );
  });

  test("dates survive as dates and buffers as a summary", () => {
    const at = new Date("2026-08-11T00:00:00.000Z");
    const safe = redactSecrets({ at, blob: Buffer.from("abc") });
    expect(safe.at).toBe(at);
    expect(safe.blob).toBe("[buffer 3b]");
  });

  test("a URL that matches nothing is returned untouched, not re-encoded", () => {
    const url = "/api/contacts?search=a%20b&tags=x,y";
    expect(redactUrlSecrets(url)).toBe(url);
  });
});
