import fsp from "node:fs/promises";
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
 */
jest.unstable_mockModule("node:dns/promises", () => {
  const lookup = async (hostname) => {
    if (hostname === "localhost") {
      return [
        { address: "127.0.0.1", family: 4 },
        { address: "::1", family: 6 },
      ];
    }
    if (hostname === "evil.example.com") {
      return [{ address: "10.0.0.5", family: 4 }];
    }
    if (hostname === "minio.internal.example") {
      return [{ address: "192.168.1.10", family: 4 }];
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

let s3;
let calls;
let originalFetch;
let workDir;
let filePath;

beforeAll(async () => {
  s3 = await import("../src/services/storage/s3Client.js");
});

beforeEach(async () => {
  calls = [];
  originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: new URL(url), options });
    return new Response(
      `<ListBucketResult><Contents><Key>a/b</Key><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents></ListBucketResult>`,
      { status: 200 },
    );
  };
  workDir = await fsp.mkdtemp(path.join(os.tmpdir(), "s3-client-test-"));
  filePath = path.join(workDir, "archive.tar.gz");
  await fsp.writeFile(filePath, "payload");
});

afterEach(async () => {
  globalThis.fetch = originalFetch;
  await fsp.rm(workDir, { recursive: true, force: true });
});

describe("endpointOf", () => {
  test("no endpoint means AWS, with no resolution needed", async () => {
    const { origin, region } = await s3.endpointOf(CREDENTIALS);
    expect(origin).toBe("https://s3.eu-central-1.amazonaws.com");
    expect(region).toBe("eu-central-1");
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
    const result = await s3.testConnection({
      ...CREDENTIALS,
      endpoint: "http://127.0.0.1:9000",
      allowPrivateEndpoint: true,
    });
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url.origin).toBe("http://127.0.0.1:9000");
  });

  test("the opt-in also arrives as the string the credential map stores", async () => {
    await s3.testConnection({
      ...CREDENTIALS,
      endpoint: "http://10.0.0.5:9000",
      allowPrivateEndpoint: "true",
    });
    expect(calls).toHaveLength(1);
    await expect(
      s3.testConnection({
        ...CREDENTIALS,
        endpoint: "http://10.0.0.5:9000",
        allowPrivateEndpoint: "false",
      }),
    ).rejects.toThrow(/private\/loopback/);
  });

  test("localhost resolves to loopback, so it needs the opt-in too", async () => {
    await expect(
      s3.testConnection({ ...CREDENTIALS, endpoint: "http://localhost:9000" }),
    ).rejects.toThrow(/resolves to a private address \(127\.0\.0\.1\)/);
    await s3.testConnection({
      ...CREDENTIALS,
      endpoint: "http://localhost:9000",
      allowPrivateEndpoint: true,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url.origin).toBe("http://localhost:9000");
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
    await s3.testConnection({
      ...CREDENTIALS,
      endpoint: "https://minio.internal.example",
      allowPrivateEndpoint: true,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url.origin).toBe("https://minio.internal.example");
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
});

describe("credential and bucket validation", () => {
  test("missing credentials fail before any request is made", async () => {
    await expect(s3.testConnection(null)).rejects.toThrow(/required/);
    await expect(s3.testConnection({})).rejects.toThrow(/required/);
    expect(calls).toHaveLength(0);
  });

  test("a missing access key or secret key fails before any request", async () => {
    const { accessKeyId, ...noKeyId } = CREDENTIALS;
    await expect(s3.testConnection(noKeyId)).rejects.toThrow(/access key id/);
    const { secretAccessKey, ...noSecret } = CREDENTIALS;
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
        s3.testConnection({ ...CREDENTIALS, bucket }),
      ).rejects.toThrow(/bucket/i);
    }
    expect(calls).toHaveLength(0);
  });

  test("a valid bucket name passes validation", async () => {
    await s3.testConnection({ ...CREDENTIALS, bucket: "my-backups-2026" });
    expect(calls).toHaveLength(1);
  });
});

describe("redirects are never followed", () => {
  test("upload, list, delete and test all pass redirect manual", async () => {
    await s3.uploadObject({
      credentials: CREDENTIALS,
      key: "k",
      filePath,
      sizeBytes: 7,
      checksum: "a".repeat(64),
    });
    await s3.listObjects({ credentials: CREDENTIALS, prefix: "" });
    await s3.deleteObject({ credentials: CREDENTIALS, key: "k" });
    await s3.testConnection(CREDENTIALS);

    expect(calls).toHaveLength(4);
    for (const call of calls) {
      expect(call.options.redirect).toBe("manual");
    }
  });
});

describe("listObjects pagination limit", () => {
  test("a listing is capped at 1,000 keys by default", async () => {
    const results = await s3.listObjects({ credentials: CREDENTIALS });
    expect(calls[0].url.searchParams.get("max-keys")).toBe("1000");
    expect(results).toEqual([
      { key: "a/b", lastModified: new Date("2026-01-01T00:00:00.000Z") },
    ]);
  });

  test("a smaller maxKeys is honoured, a larger one is capped", async () => {
    await s3.listObjects({ credentials: CREDENTIALS, maxKeys: 5 });
    expect(calls[0].url.searchParams.get("max-keys")).toBe("5");
    await s3.listObjects({ credentials: CREDENTIALS, maxKeys: 5000 });
    expect(calls[1].url.searchParams.get("max-keys")).toBe("1000");
  });
});
