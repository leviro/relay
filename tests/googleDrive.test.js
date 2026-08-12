import { jest } from "@jest/globals";

/**
 * The Google Drive backup destination.
 *
 * Untested until now, and the one provider with a genuine protocol to get
 * wrong: S3 is a signed PUT, Drive is an OAuth refresh, a folder walk (Drive
 * has no paths — a folder is a *file* whose parent is another file), a
 * resumable upload handshake, and a delete by opaque id. Each step has a way
 * to fail silently:
 *
 *  - a consent URL missing `access_type=offline` yields no refresh token, and
 *    the backup breaks an hour after it was configured;
 *  - a folder walk that creates instead of searching makes a new `2026/08` on
 *    every run, so a month's backups end up in thirty different folders and
 *    retention finds none of them;
 *  - a resumable upload whose session URL is ignored uploads to the wrong
 *    place, or nowhere.
 *
 * `fetch` is the boundary and the only thing replaced; the adapter builds
 * every request itself.
 */

jest.unstable_mockModule("../src/lib/logger.js", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  createLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  }),
}));

const drive = await import("../src/services/storage/googleDrive.js");

const CREDENTIALS = {
  clientId: "1234.apps.googleusercontent.com",
  clientSecret: "GOCSPX-not-a-real-secret",
  refreshToken: "1//0g-refresh-token",
};

let calls = [];
/**
 * `[predicate, responder]` pairs, first match wins.
 *
 * A predicate rather than a substring, because Drive's endpoints are prefixes
 * of one another: the upload initiation is `upload/drive/v3/files`, a folder
 * search and a folder creation are both `drive/v3/files` and differ only by
 * method, and a listing is a search that differs only by its `q`. Substring
 * routing quietly answers the wrong call and the test passes on a request it
 * never made.
 */
let routes = [];
const originalFetch = globalThis.fetch;

/**
 * @param {object} body
 * @param {{status?: number, headers?: Record<string,string>}} [init]
 */
const reply = (body, init = {}) => ({
  ok: (init.status ?? 200) < 400,
  status: init.status ?? 200,
  headers: new Headers(init.headers ?? {}),
  json: async () => body,
});

beforeEach(() => {
  calls = [];
  routes = [];
  globalThis.fetch = jest.fn(async (url, options = {}) => {
    const href = String(url);
    const method = options.method ?? "GET";
    calls.push({ url: href, options, method });
    const match = routes.find(([matches]) => matches(href, method));
    if (!match) throw new Error(`No route for ${method} ${href}`);
    return match[1](href, options);
  });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

/**
 * Drive's `q` parameter, decoded.
 *
 * Through `URLSearchParams`, not `decodeURIComponent`: the query is
 * form-encoded, so its spaces are `+` and the naive decode leaves them —
 * which makes every "does the query say X" check silently false.
 */
const queryOf = (url) => new URL(url).searchParams.get("q") ?? "";

/** Predicates naming each of Drive's endpoints exactly. */
const IS = {
  token: (url) => url.includes("oauth2.googleapis.com/token"),
  folderSearch: (url, method) =>
    method === "GET" &&
    url.startsWith("https://www.googleapis.com/drive/v3/files?") &&
    queryOf(url).includes("mimeType = "),
  folderCreate: (url, method) =>
    method === "POST" && url === "https://www.googleapis.com/drive/v3/files",
  uploadInit: (url) => url.includes("upload/drive/v3/files"),
  list: (url, method) =>
    method === "GET" &&
    url.startsWith("https://www.googleapis.com/drive/v3/files?") &&
    queryOf(url).includes("mimeType != "),
  remove: (_url, method) => method === "DELETE",
  about: (url) => url.includes("drive/v3/about"),
};

const route = (predicate, responder) => routes.push([predicate, responder]);

/** The token endpoint always answers; everything else is per-test. */
function tokenRoute() {
  route(IS.token, async () =>
    reply({ access_token: "ya29.access", refresh_token: "1//new" }),
  );
}

const requestsTo = (predicate) =>
  calls.filter((call) => predicate(call.url, call.method));

describe("the consent screen", () => {
  test("asks for offline access and forces the prompt", async () => {
    // Both, or a re-authorisation of an already-granted client comes back with
    // an access token only and no refresh token — and the destination works
    // for one hour and then stops, with nothing in the UI to explain it.
    const url = new URL(
      drive.authorizationUrl({
        clientId: CREDENTIALS.clientId,
        baseUrl: "https://scheduler.example.com",
        state: "dest-123",
      }),
    );

    expect(url.origin + url.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("state")).toBe("dest-123");
  });

  test("the redirect URI matches the route that is actually mounted", async () => {
    // Google matches it exactly against the console entry, and the callback is
    // mounted ahead of `internalOnly` because it arrives as a top-level
    // browser navigation. A trailing slash on the base URL must not change it.
    expect(drive.redirectUri("https://scheduler.example.com")).toBe(
      "https://scheduler.example.com/api/backups/oauth/google/callback",
    );
    expect(drive.redirectUri("https://scheduler.example.com///")).toBe(
      "https://scheduler.example.com/api/backups/oauth/google/callback",
    );
  });

  test("asks only for the scope that keeps the operator's own files safe", async () => {
    // `drive.file` sees only what this app created, so a retention sweep
    // cannot reach anything the operator put in the folder themselves.
    const url = new URL(
      drive.authorizationUrl({
        clientId: CREDENTIALS.clientId,
        baseUrl: "https://x.test",
        state: "s",
      }),
    );
    expect(url.searchParams.get("scope")).toBe(drive.DRIVE_SCOPE);
    expect(drive.DRIVE_SCOPE).toMatch(/drive\.file$/);
  });
});

describe("exchanging the code", () => {
  test("posts the form Google expects and keeps the refresh token", async () => {
    route(IS.token, async () =>
      reply({ refresh_token: "1//refresh", access_token: "ya29" }),
    );

    await expect(
      drive.exchangeCode({
        clientId: CREDENTIALS.clientId,
        clientSecret: CREDENTIALS.clientSecret,
        code: "4/one-time-code",
        baseUrl: "https://scheduler.example.com",
      }),
    ).resolves.toEqual({ refreshToken: "1//refresh", accessToken: "ya29" });

    const body = new URLSearchParams(calls[0].options.body.toString());
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("4/one-time-code");
    expect(body.get("redirect_uri")).toBe(
      "https://scheduler.example.com/api/backups/oauth/google/callback",
    );
  });

  test("Google's own error text is surfaced, not a status code", async () => {
    // "invalid_grant" against a re-used code is the single most common thing
    // to hit here, and "HTTP 400" does not tell the operator to start again.
    route(IS.token, async () =>
      reply(
        {
          error: "invalid_grant",
          error_description: "Code was already redeemed",
        },
        { status: 400 },
      ),
    );

    await expect(
      drive.exchangeCode({
        ...CREDENTIALS,
        code: "used",
        baseUrl: "https://x",
      }),
    ).rejects.toThrow(/Code was already redeemed/);
  });
});

describe("finding the folder", () => {
  test("searches each level before creating it", async () => {
    // Drive lets two folders share a name under the same parent, so a walk
    // that only created would make a fresh `2026/08` every night — a month of
    // backups in thirty folders, and a retention sweep that finds none of
    // them because it is looking in the newest one.
    tokenRoute();
    route(IS.folderSearch, async () =>
      reply({ files: [{ id: "existing-2026", name: "2026" }] }),
    );
    route(IS.uploadInit, async () =>
      reply({}, { headers: { location: "https://session" } }),
    );
    route(
      (url) => url === "https://session",
      async () => reply({ id: "file-1" }),
    );

    await drive.uploadFile({
      credentials: CREDENTIALS,
      folderPath: "2026",
      fileName: "backup.tar.gz",
      filePath: new URL("../package.json", import.meta.url).pathname,
      sizeBytes: 10,
    });

    // A search, and no creation — the POST to the files endpoint would be a
    // folder creation, and there is none.
    const lookups = requestsTo(IS.folderSearch);
    expect(lookups).toHaveLength(1);
    expect(queryOf(lookups[0].url)).toContain("name = '2026'");
    expect(queryOf(lookups[0].url)).toContain("trashed = false");
    expect(requestsTo(IS.folderCreate)).toHaveLength(0);
  });

  test("creates only the levels that are missing, in order", async () => {
    tokenRoute();
    let lookup = 0;
    route(IS.folderSearch, async () => {
      lookup += 1;
      // "2026" exists, "08" does not.
      return reply(
        lookup === 1 ? { files: [{ id: "y-2026" }] } : { files: [] },
      );
    });
    route(IS.folderCreate, async (_url, options) => {
      const body = JSON.parse(options.body);
      expect(body.mimeType).toBe("application/vnd.google-apps.folder");
      expect(body.name).toBe("08");
      // Created *under* the folder found at the level above.
      expect(body.parents).toEqual(["y-2026"]);
      return reply({ id: "m-08" });
    });
    route(IS.uploadInit, async () =>
      reply({}, { headers: { location: "https://session" } }),
    );
    route(
      (url) => url === "https://session",
      async () => reply({ id: "file-1" }),
    );

    await drive.uploadFile({
      credentials: CREDENTIALS,
      folderPath: "2026/08",
      fileName: "backup.tar.gz",
      filePath: new URL("../package.json", import.meta.url).pathname,
      sizeBytes: 10,
    });

    expect(lookup).toBe(2);
  });

  test("a quote in a folder name cannot break out of the query", async () => {
    // The path template is operator-supplied and Drive's `q` is a string
    // language with `'` delimiters. An unescaped one is a syntax error at
    // best, and a query that matches something else at worst.
    tokenRoute();
    route(IS.folderSearch, async () => reply({ files: [{ id: "f" }] }));
    route(IS.uploadInit, async () =>
      reply({}, { headers: { location: "https://session" } }),
    );
    route(
      (url) => url === "https://session",
      async () => reply({ id: "file-1" }),
    );

    await drive.uploadFile({
      credentials: CREDENTIALS,
      folderPath: "o'brien",
      fileName: "b.tar.gz",
      filePath: new URL("../package.json", import.meta.url).pathname,
      sizeBytes: 10,
    });

    const query = queryOf(requestsTo(IS.folderSearch)[0].url);
    expect(query).toContain("\\'");
    expect(query).not.toMatch(/name = 'o'brien'/);
  });
});

describe("uploading", () => {
  /** The three-hop resumable dance, wired up. */
  function resumableRoutes({ sessionUrl = "https://session/upload-1" } = {}) {
    tokenRoute();
    route(IS.folderSearch, async () => reply({ files: [{ id: "f" }] }));
    route(IS.uploadInit, async () =>
      reply({}, { headers: { location: sessionUrl } }),
    );
    route(
      (url) => url === sessionUrl,
      async () =>
        reply({
          id: "drive-file-9",
          name: "backup.tar.gz",
          webViewLink: "https://drive.google.com/file/d/drive-file-9/view",
        }),
    );
  }

  const upload = () =>
    drive.uploadFile({
      credentials: CREDENTIALS,
      folderPath: "backups",
      fileName: "backup.tar.gz",
      filePath: new URL("../package.json", import.meta.url).pathname,
      sizeBytes: 1234,
    });

  test("declares the length and type up front, then PUTs to the session URL", async () => {
    // Drive decides whether to accept the upload from the declared size, and
    // the bytes must go to the URL it hands back — not to the endpoint that
    // started the session.
    resumableRoutes();
    await upload();

    const [init] = requestsTo(IS.uploadInit);
    expect(init.method).toBe("POST");
    expect(init.options.headers["X-Upload-Content-Length"]).toBe("1234");
    expect(init.options.headers["X-Upload-Content-Type"]).toBe(
      "application/gzip",
    );
    expect(init.url).toContain("uploadType=resumable");

    const [put] = requestsTo((url) => url === "https://session/upload-1");
    expect(put.method).toBe("PUT");
    expect(put.options.headers["Content-Length"]).toBe("1234");
  });

  test("the recorded key is Drive's file id — the handle retention deletes by", async () => {
    resumableRoutes();
    await expect(upload()).resolves.toEqual({
      key: "drive-file-9",
      location: "https://drive.google.com/file/d/drive-file-9/view",
    });
  });

  test("a missing session URL is an error, not a silent no-op", async () => {
    // Without the `location` header there is nowhere to send the bytes, and
    // continuing would report a successful backup that never happened.
    tokenRoute();
    route(IS.folderSearch, async () => reply({ files: [{ id: "f" }] }));
    route(IS.uploadInit, async () => reply({}));

    await expect(upload()).rejects.toThrow(/upload session URL/i);
  });

  test("a refresh that fails stops the upload before any bytes move", async () => {
    route(IS.token, async () =>
      reply(
        { error: { message: "Token has been expired or revoked." } },
        { status: 400 },
      ),
    );

    await expect(upload()).rejects.toThrow(/expired or revoked/i);
    expect(requestsTo(IS.uploadInit)).toHaveLength(0);
  });
});

describe("listing and deleting", () => {
  test("a listing is scoped to the folder and excludes folders themselves", async () => {
    tokenRoute();
    route(IS.folderSearch, async () => reply({ files: [{ id: "parent" }] }));
    route(IS.list, async () =>
      reply({
        files: [
          { id: "a", name: "new.tar.gz", createdTime: "2026-08-02T00:00:00Z" },
          { id: "b", name: "old.tar.gz", createdTime: "2026-08-01T00:00:00Z" },
        ],
      }),
    );

    const files = await drive.listFiles({
      credentials: CREDENTIALS,
      folderPath: "backups",
    });

    expect(files).toEqual([
      {
        key: "a",
        name: "new.tar.gz",
        createdTime: new Date("2026-08-02T00:00:00Z"),
      },
      {
        key: "b",
        name: "old.tar.gz",
        createdTime: new Date("2026-08-01T00:00:00Z"),
      },
    ]);
  });

  test("a delete addresses the id, url-encoded", async () => {
    tokenRoute();
    route(IS.remove, async () => reply({}, { status: 204 }));

    await drive.deleteFile({ credentials: CREDENTIALS, key: "id/with slash" });

    const [request] = requestsTo(IS.remove);
    expect(request.url).toContain(encodeURIComponent("id/with slash"));
  });

  test("deleting something already gone is success, not a failure", async () => {
    // Retention runs repeatedly, and a 404 means the state it wanted is the
    // state that exists. Treating it as an error would leave the row's key in
    // place and retry the same delete every night.
    tokenRoute();
    route(IS.remove, async () =>
      reply({ error: { message: "File not found" } }, { status: 404 }),
    );

    await expect(
      drive.deleteFile({ credentials: CREDENTIALS, key: "gone" }),
    ).resolves.toBeUndefined();
  });

  test("any other delete failure is reported", async () => {
    tokenRoute();
    route(IS.remove, async () =>
      reply(
        { error: { message: "Insufficient permissions" } },
        { status: 403 },
      ),
    );

    await expect(
      drive.deleteFile({ credentials: CREDENTIALS, key: "locked" }),
    ).rejects.toThrow(/Insufficient permissions/);
  });
});

describe("the connection test", () => {
  test("names the account the operator authorised", async () => {
    // A settings readback cannot answer "is this actually connected, and as
    // whom" — the email is what tells an operator they authorised the wrong
    // Google account, which is otherwise invisible until a backup goes to the
    // wrong Drive.
    tokenRoute();
    route(IS.about, async () =>
      reply({ user: { emailAddress: "ops@example.com" } }),
    );

    await expect(drive.testConnection(CREDENTIALS)).resolves.toEqual({
      ok: true,
      detail: "Authorised as ops@example.com",
    });
  });

  test("a revoked refresh token fails the test rather than passing quietly", async () => {
    route(IS.token, async () =>
      reply({ error_description: "Token has been revoked" }, { status: 400 }),
    );

    await expect(drive.testConnection(CREDENTIALS)).rejects.toThrow(/revoked/i);
  });
});
