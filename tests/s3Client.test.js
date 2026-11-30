import fsp from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { jest } from "@jest/globals";

/**
 * The S3 client resolves custom endpoint hostnames, and this VM's resolver
 * answers every name with a sinkhole address — so DNS is doubled here, with
 * a fixed answer per hostname. A public name resolves public, `localhost`
 * resolves loopback, `evil.example.com` resolves private, and an unknown
 * name does not resolve at all. What the client does with each answer is
 * what is under test, not the resolver.
 *
 * The transport is *not* doubled: requests go to a real HTTP server on
 * 127.0.0.1, so what the socket dials — the pinned address, the `Host`
 * header, the redirect that is never followed — is observed, not assumed.
 * Every lookup the client makes is recorded on `globalThis.__s3DnsLookups`,
 * which is how the pinning tests prove the name is resolved once, for the
 * check, and never again at connect time.
 */
jest.unstable_mockModule("node:dns/promises", () => {
  if (!globalThis.__s3DnsLookups) globalThis.__s3DnsLookups = [];
  const lookups = globalThis.__s3DnsLookups;
  const lookup = async (hostname) => {
    lookups.push(hostname);
    if (hostname === "localhost") {
      return [{ address: "127.0.0.1", family: 4 }];
    }
    if (hostname === "evil.example.com") {
      return [{ address: "10.0.0.5", family: 4 }];
    }
    if (hostname === "minio.internal.example") {
      return [{ address: "192.168.1.10", family: 4 }];
    }
    if (hostname === "pinned.example.invalid") {
      return [{ address: "127.0.0.1", family: 4 }];
    }
    if (hostname === "mixed.example.com") {
      return [
        { address: "93.184.216.34", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ];
    }
    if (hostname === "unresolvable.example") {
      throw Object.assign(new Error("getaddrinfo ENOTFOUND"), {
        code: "ENOTFOUND",
      });
    }
    return [{ address: "93.184.216.34", family: 4 }];
  };
  return { default: { lookup }, lookup };
});

// Synthetic example keys, the same shape as the AWS documentation examples.
const CREDENTIALS = {
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  bucket: "my-backups",
  region: "eu-central-1",
};

const LIST_XML = `<ListBucketResult><Contents><Key>a/b</Key><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents></ListBucketResult>`;

let s3;
/** Every request the local server received, newest last. */
let calls;
/** What the local server answers with next. */
let nextResponse;
let server;
let port;
let tlsServer;
let tlsPort;
let tlsCalls;
let workDir;
let filePath;

beforeAll(async () => {
  s3 = await import("../src/services/storage/s3Client.js");

  calls = [];
  nextResponse = { status: 200, body: LIST_XML };
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      calls.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      const { status, body, headers } = nextResponse;
      res.writeHead(status, { "Content-Type": "application/xml", ...headers });
      res.end(body);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;

  // A real HTTPS server with a self-signed certificate (see
  // tests/fixtures/s3-test-cert.pem — test-only, for 127.0.0.1). A request
  // that reaches it has passed TLS verification, which it must not: the
  // point of this server is that the handshake fails.
  tlsCalls = 0;
  const [cert, key] = await Promise.all([
    fsp.readFile(new URL("./fixtures/s3-test-cert.pem", import.meta.url)),
    fsp.readFile(new URL("./fixtures/s3-test-key.pem", import.meta.url)),
  ]);
  tlsServer = https.createServer({ cert, key }, (_req, res) => {
    tlsCalls += 1;
    res.writeHead(200, { "Content-Type": "application/xml" });
    res.end(LIST_XML);
  });
  await new Promise((resolve) => tlsServer.listen(0, "127.0.0.1", resolve));
  tlsPort = tlsServer.address().port;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await new Promise((resolve) => tlsServer.close(resolve));
});

beforeEach(async () => {
  calls = [];
  nextResponse = { status: 200, body: LIST_XML };
  workDir = await fsp.mkdtemp(path.join(os.tmpdir(), "s3-client-test-"));
  filePath = path.join(workDir, "archive.tar.gz");
  await fsp.writeFile(filePath, "payload");
});

afterEach(async () => {
  await fsp.rm(workDir, { recursive: true, force: true });
});

/** Credentials pointed at the local server, as a private MinIO would be. */
function localCredentials(extra = {}) {
  return {
    ...CREDENTIALS,
    endpoint: `http://127.0.0.1:${port}`,
    allowPrivateEndpoint: true,
    ...extra,
  };
}

describe("endpointOf", () => {
  test("no endpoint means AWS, with no resolution needed", async () => {
    const { origin, region, addresses } = await s3.endpointOf(CREDENTIALS);
    expect(origin).toBe("https://s3.eu-central-1.amazonaws.com");
    expect(region).toBe("eu-central-1");
    expect(addresses).toBeNull();
  });

  test("a custom endpoint returns the addresses the check approved", async () => {
    const { origin, addresses } = await s3.endpointOf({
      ...CREDENTIALS,
      endpoint: "https://storage.example.com",
    });
    expect(origin).toBe("https://storage.example.com");
    expect(addresses).toEqual([{ address: "93.184.216.34", family: 4 }]);
  });

  test("an endpoint with no scheme defaults to https", async () => {
    const { origin } = await s3.endpointOf({
      ...CREDENTIALS,
      endpoint: "acct.r2.cloudflarestorage.com",
    });
    expect(origin).toBe("https://acct.r2.cloudflarestorage.com");
  });

  test("an explicit http endpoint is kept for a public host", async () => {
    const { origin } = await s3.endpointOf({
      ...CREDENTIALS,
      endpoint: "http://storage.example.com",
    });
    expect(origin).toBe("http://storage.example.com");
  });

  test("a non-http(s) scheme is rejected", async () => {
    for (const endpoint of [
      "ftp://storage.example.com",
      "file:///etc/passwd",
      "gopher://storage.example.com",
    ]) {
      await expect(s3.endpointOf({ ...CREDENTIALS, endpoint })).rejects.toThrow(
        /must use http or https/,
      );
    }
  });

  test("an endpoint carrying credentials is rejected", async () => {
    await expect(
      s3.endpointOf({
        ...CREDENTIALS,
        endpoint: "https://user:pass@storage.example.com",
      }),
    ).rejects.toThrow(/cannot carry credentials/);
  });

  test("a malformed endpoint is rejected", async () => {
    await expect(
      s3.endpointOf({ ...CREDENTIALS, endpoint: "https://[::1" }),
    ).rejects.toThrow();
  });
});

describe("region validation", () => {
  test("real regions and auto pass, and an absent region means auto", () => {
    for (const region of [
      "eu-central-1",
      "us-east-1",
      "us-gov-west-1",
      "ap-southeast-2",
      "auto",
      undefined,
      "",
      "  eu-west-1  ",
    ]) {
      expect(s3.validateRegion(region)).toBe(
        String(region ?? "").trim() || "auto",
      );
    }
  });

  test("a region that bends the hostname or the scope is rejected", async () => {
    for (const region of [
      "eu-central-1/../../etc",
      "us-east-1.evil.com",
      "https://us-east-1",
      "us east 1",
      "US-EAST-1",
      "us-east-",
      "us--east-1",
      "eu-central-1@evil.com",
      "eu-central-1?x=1",
      "..",
      "a",
    ]) {
      expect(() => s3.validateRegion(region)).toThrow(/Invalid S3 region/);
      // The rejection happens before any endpoint is built or any request
      // is made — the AWS hostname must never contain the bad value.
      await expect(s3.endpointOf({ ...CREDENTIALS, region })).rejects.toThrow(
        /Invalid S3 region/,
      );
    }
    expect(calls).toHaveLength(0);
  });
});

describe("private endpoints", () => {
  test("a private literal address is refused without an opt-in", async () => {
    for (const endpoint of [
      "http://127.0.0.1:9000",
      "http://10.0.0.5:9000",
      "http://192.168.1.5:9000",
      "http://[::1]:9000",
    ]) {
      await expect(
        s3.testConnection({ ...CREDENTIALS, endpoint }),
      ).rejects.toThrow(/private\/loopback/);
    }
    expect(calls).toHaveLength(0);
  });

  test("a private literal address is allowed with the opt-in", async () => {
    const result = await s3.testConnection(localCredentials());
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url).toBe("/my-backups?list-type=2&max-keys=1");
    expect(calls[0].headers.host).toBe(`127.0.0.1:${port}`);
    expect(calls[0].headers.authorization).toMatch(/^AWS4-HMAC-SHA256 /);
  });

  test("the opt-in also arrives as the string the credential map stores", async () => {
    await s3.testConnection(localCredentials({ allowPrivateEndpoint: "true" }));
    expect(calls).toHaveLength(1);
    await expect(
      s3.testConnection(localCredentials({ allowPrivateEndpoint: "false" })),
    ).rejects.toThrow(/private\/loopback/);
  });

  test("localhost resolves to loopback, so it needs the opt-in too", async () => {
    await expect(
      s3.testConnection({
        ...CREDENTIALS,
        endpoint: `http://localhost:${port}`,
      }),
    ).rejects.toThrow(/resolves to a private address \(127\.0\.0\.1\)/);
    await s3.testConnection({
      ...CREDENTIALS,
      endpoint: `http://localhost:${port}`,
      allowPrivateEndpoint: true,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].headers.host).toBe(`localhost:${port}`);
  });

  test("a hostname resolving to a private address is refused", async () => {
    await expect(
      s3.testConnection({
        ...CREDENTIALS,
        endpoint: "https://evil.example.com",
      }),
    ).rejects.toThrow(/resolves to a private address \(10\.0\.0\.5\)/);
    expect(calls).toHaveLength(0);
  });

  test("a hostname resolving to a private address is allowed with the opt-in", async () => {
    const { origin, addresses } = await s3.endpointOf({
      ...CREDENTIALS,
      endpoint: "https://minio.internal.example",
      allowPrivateEndpoint: true,
    });
    expect(origin).toBe("https://minio.internal.example");
    expect(addresses).toEqual([{ address: "192.168.1.10", family: 4 }]);
  });

  test("a name that cannot be resolved fails closed", async () => {
    await expect(
      s3.testConnection({
        ...CREDENTIALS,
        endpoint: "https://unresolvable.example",
      }),
    ).rejects.toThrow(/Could not resolve/);
    expect(calls).toHaveLength(0);
  });

  test("one private answer among public ones still refuses the host", async () => {
    await expect(
      s3.testConnection({
        ...CREDENTIALS,
        endpoint: "https://mixed.example.com",
      }),
    ).rejects.toThrow(/resolves to a private address \(127\.0\.0\.1\)/);
    expect(calls).toHaveLength(0);
  });
});

describe("DNS rebinding is closed by pinning", () => {
  test("the socket dials the checked address while the name travels in Host", async () => {
    // `pinned.example.invalid` exists only in the doubled resolver: if the
    // client resolved the name again at connect time, real DNS would answer
    // NXDOMAIN and this would fail. Reaching the server proves the socket
    // went to the address the check approved.
    const result = await s3.testConnection({
      ...CREDENTIALS,
      endpoint: `http://pinned.example.invalid:${port}`,
      allowPrivateEndpoint: true,
    });
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    // Not rewritten to the IP: a virtual host and a TLS certificate both
    // need the name, which is why pinning happens at the socket and not in
    // the URL.
    expect(calls[0].headers.host).toBe(`pinned.example.invalid:${port}`);
  });

  test("the name is resolved once, for the check, and never again", async () => {
    const countFor = (name) =>
      globalThis.__s3DnsLookups.filter((entry) => entry === name).length;
    const before = countFor("pinned.example.invalid");
    await s3.testConnection({
      ...CREDENTIALS,
      endpoint: `http://pinned.example.invalid:${port}`,
      allowPrivateEndpoint: true,
    });
    // Exactly one lookup for this host: the check in `endpointOf`. The
    // connection dialled the pinned address without resolving again — a
    // second lookup would be the rebinding window reopening.
    expect(countFor("pinned.example.invalid") - before).toBe(1);
    expect(calls).toHaveLength(1);
  });
});

describe("TLS verification is never disabled", () => {
  test("a self-signed endpoint is refused at the handshake", async () => {
    await expect(
      s3.testConnection({
        ...CREDENTIALS,
        endpoint: `https://127.0.0.1:${tlsPort}`,
        allowPrivateEndpoint: true,
      }),
    ).rejects.toThrow(/self-signed certificate/);
    // The handshake failed before any HTTP was spoken: had verification
    // been switched off, the request would have arrived instead.
    expect(tlsCalls).toBe(0);
  });
});

describe("credential and bucket validation", () => {
  test("missing credentials fail before any request is made", async () => {
    await expect(s3.testConnection(null)).rejects.toThrow(/required/);
    await expect(s3.testConnection({})).rejects.toThrow(/required/);
    expect(calls).toHaveLength(0);
  });

  test("a missing access key or secret key fails before any request", async () => {
    const { accessKeyId, ...noKeyId } = localCredentials();
    await expect(s3.testConnection(noKeyId)).rejects.toThrow(/access key id/);
    const { secretAccessKey, ...noSecret } = localCredentials();
    await expect(s3.testConnection(noSecret)).rejects.toThrow(
      /secret access key/,
    );
    expect(calls).toHaveLength(0);
  });

  test("bucket names follow the S3 rules", async () => {
    for (const bucket of [
      undefined,
      "",
      "ab",
      "My-Bucket",
      "my_bucket",
      "192.168.1.1",
      "my..bucket",
      "-my-bucket",
      "my-bucket-",
    ]) {
      await expect(
        s3.testConnection(localCredentials({ bucket })),
      ).rejects.toThrow(/bucket/i);
    }
    expect(calls).toHaveLength(0);
  });

  test("a valid bucket name passes validation", async () => {
    await s3.testConnection(localCredentials({ bucket: "my-backups-2026" }));
    expect(calls).toHaveLength(1);
  });
});

describe("redirects are never followed", () => {
  test("upload, list, delete and test each make exactly one request", async () => {
    await s3.uploadObject({
      credentials: localCredentials(),
      key: "k",
      filePath,
      sizeBytes: 7,
      checksum: "a".repeat(64),
    });
    await s3.listObjects({ credentials: localCredentials(), prefix: "" });
    await s3.deleteObject({ credentials: localCredentials(), key: "k" });
    await s3.testConnection(localCredentials());

    expect(calls).toHaveLength(4);
    expect(calls.map((call) => call.method)).toEqual([
      "PUT",
      "GET",
      "DELETE",
      "GET",
    ]);
    // The upload carried the file, signed with its real hash.
    expect(calls[0].body).toBe("payload");
    expect(calls[0].headers["x-amz-content-sha256"]).toBe("a".repeat(64));
    expect(calls[0].headers["content-length"]).toBe("7");
  });

  test("a 3xx answer is an error, not a hop to another host", async () => {
    nextResponse = {
      status: 302,
      body: "",
      headers: { location: "http://169.254.169.254/latest/meta-data/" },
    };
    await expect(s3.testConnection(localCredentials())).rejects.toThrow(
      /Bucket check failed \(302\)/,
    );
    // One request went out and nothing followed it — had the client chased
    // the Location, the metadata endpoint would have been next.
    expect(calls).toHaveLength(1);
  });
});

describe("listObjects pagination limit", () => {
  test("a listing is capped at 1,000 keys by default", async () => {
    const results = await s3.listObjects({ credentials: localCredentials() });
    expect(calls[0].url).toContain("max-keys=1000");
    expect(results).toEqual([
      { key: "a/b", lastModified: new Date("2026-01-01T00:00:00.000Z") },
    ]);
  });

  test("a smaller maxKeys is honoured, a larger one is capped", async () => {
    await s3.listObjects({ credentials: localCredentials(), maxKeys: 5 });
    expect(calls[0].url).toContain("max-keys=5");
    await s3.listObjects({ credentials: localCredentials(), maxKeys: 5000 });
    expect(calls[1].url).toContain("max-keys=1000");
  });
});

describe("error responses", () => {
  test("an error response surfaces the provider's own message", async () => {
    nextResponse = {
      status: 404,
      body: "<Error><Code>NoSuchBucket</Code><Message>The specified bucket does not exist</Message></Error>",
    };
    await expect(s3.testConnection(localCredentials())).rejects.toThrow(
      /The specified bucket does not exist/,
    );
  });
});
