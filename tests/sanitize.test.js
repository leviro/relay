import { jest } from "@jest/globals";

jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({ warn: jest.fn(), info: jest.fn(), error: jest.fn() }),
}));

const { escapeHtml, sanitizeBody, sanitizeQuery, stripOperatorKeys } =
  await import("../src/middleware/sanitize.js");

/** Run the middleware over a body and hand back what the route would see. */
function run(body) {
  const req = { body, path: "/api/templates" };
  sanitizeBody()(req, {}, () => {});
  return req.body;
}

describe("request body hardening", () => {
  test("leaves message text exactly as the user typed it", () => {
    // This is the regression. Escaping request bodies stored every backtick as
    // `&#x60;`, so a template saved with a fenced block came back out with the
    // fence spelled as an HTML entity and stopped rendering as code.
    const text = [
      "Hello, **{{name}}** this is __italic__ and `inline code`",
      "```js",
      'console.log("hi");',
      "```",
    ].join("\n");

    expect(run({ text }).text).toBe(text);
  });

  test("leaves cron expressions and path templates intact", () => {
    // `/` was escaped to `&#x2F;`, which silently corrupts both of these — a
    // backup would then upload to a folder literally named "leviro-relay&#x2F;…".
    const body = run({
      cron: "*/15 * * * *",
      pathTemplate: "leviro-relay/{{YYYY}}/{{MM}}",
      nameTemplate: "backup-{{datetime}}.tar.gz",
    });

    expect(body.cron).toBe("*/15 * * * *");
    expect(body.pathTemplate).toBe("leviro-relay/{{YYYY}}/{{MM}}");
    expect(body.nameTemplate).toBe("backup-{{datetime}}.tar.gz");
  });

  test("leaves base64 padding and query strings intact", () => {
    // `=` was escaped to `&#x3D;`, which breaks a stored secret access key.
    const body = run({
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY=",
      endpoint: "https://s3.eu-central-1.amazonaws.com/?versioning=true",
    });

    expect(body.secretAccessKey).toBe(
      "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY=",
    );
    expect(body.endpoint).toBe(
      "https://s3.eu-central-1.amazonaws.com/?versioning=true",
    );
  });

  test("leaves Arabic text and its punctuation alone", () => {
    const text = "مرحبًا {{name}}، طلبك جاهز — «شكرًا»";
    expect(run({ text }).text).toBe(text);
  });

  test("drops MongoDB operator keys", () => {
    // findOne({ token: { $ne: null } }) is the classic auth bypass.
    const body = run({ username: "admin", password: { $ne: null } });

    expect(body.username).toBe("admin");
    expect(body.password).toEqual({});
  });

  test("drops dotted keys that reach into subdocuments", () => {
    const body = run({ name: "ok", "schedule.cron": "* * * * *" });

    expect(body).toEqual({ name: "ok" });
  });

  test("drops prototype-pollution keys at any depth", () => {
    const body = run({
      nested: { __proto__: { polluted: true }, keep: 1 },
      constructor: { prototype: { polluted: true } },
    });

    expect(body.nested).toEqual({ keep: 1 });
    expect(body).not.toHaveProperty("constructor.prototype.polluted");
    expect({}.polluted).toBeUndefined();
  });

  test("walks arrays without flattening them", () => {
    const body = run({
      recipients: [{ jid: "1@s.whatsapp.net", $where: "1" }, { jid: "2@g.us" }],
    });

    expect(body.recipients).toEqual([
      { jid: "1@s.whatsapp.net" },
      { jid: "2@g.us" },
    ]);
  });

  test("passes non-plain objects through untouched", () => {
    const when = new Date("2026-08-05T10:00:00.000Z");
    expect(stripOperatorKeys({ scheduleAt: when }).scheduleAt).toBe(when);
  });

  test("escapeHtml is still available for output that is HTML", () => {
    expect(escapeHtml("<script>alert(1)</script>")).toBe(
      "&lt;script&gt;alert(1)&lt;&#x2F;script&gt;",
    );
    expect(escapeHtml(42)).toBe(42);
  });

  test("sanitizeQuery strips operator and dotted keys on Express 5 read-only getter", () => {
    const rawQuery = { $ne: "1", "a.b": "2", search: "hello" };
    const req = {};
    Object.defineProperty(req, "query", {
      configurable: true,
      enumerable: true,
      get: () => rawQuery,
    });
    sanitizeQuery()(req, {}, () => {});
    expect(req.query).toEqual({ search: "hello" });
  });
});
