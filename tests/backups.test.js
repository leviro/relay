import { createWriteStream } from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { jest } from "@jest/globals";
import { toBackupDestinationDto, toBackupRunDto } from "../src/dto/backup.js";

/**
 * The S3 client now resolves custom endpoint hostnames before connecting
 * (see tests/s3Client.test.js for the per-answer cases). This file doubles
 * DNS, so it answers public for every name here — and the signing tests
 * below point the client at a real HTTP server on 127.0.0.1 instead of the
 * AWS host, so the signature is read off a request that actually arrived
 * rather than one a stand-in recorded.
 */
jest.unstable_mockModule("node:dns/promises", () => {
  const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  return { default: { lookup }, lookup };
});

import {
  renderFileName,
  renderFolderPath,
  renderTemplate,
} from "../src/lib/pathTemplate.js";
import {
  decryptSecret,
  decryptSecretMap,
  encryptSecret,
  encryptSecretMap,
  secretHint,
} from "../src/lib/secretCrypto.js";
import { writeTarGz } from "../src/lib/tarStream.js";

describe("path templates", () => {
  const at = new Date("2026-08-04T15:07:09");

  test("expands the date parts a backup name needs", () => {
    expect(renderTemplate("{{YYYY}}-{{MM}}-{{DD}} {{HH}}:{{mm}}", at)).toBe(
      "2026-08-04 15:07",
    );
    expect(renderTemplate("{{date}} {{weekday}} {{monthName}}", at)).toBe(
      "2026-08-04 Tuesday August",
    );
  });

  test("an unknown token is left visible rather than blanked", () => {
    // Blanking it would silently collapse the path, and every run would then
    // overwrite the previous one — the one thing a backup must not do.
    expect(renderTemplate("a/{{nope}}/b", at)).toBe("a/{{nope}}/b");
  });

  test("whitespace inside the braces is ignored", () => {
    expect(renderTemplate("{{ YYYY }}", at)).toBe("2026");
  });

  test("a file name cannot contain a path separator", () => {
    expect(renderFileName("../../etc/passwd", at)).not.toContain("/");
    expect(renderFileName("a\\b", at)).toBe("a-b");
  });

  test("a file name never starts with a dot", () => {
    expect(renderFileName(".hidden", at)).toBe("hidden");
  });

  test("an empty name template still produces something unique", () => {
    expect(renderFileName("", at)).toMatch(/^backup-\d+$/);
  });

  test("folder paths normalise to a/b/c with no traversal", () => {
    expect(renderFolderPath("/backups//{{YYYY}}/../{{MM}}/", at)).toBe(
      "backups/2026/08",
    );
    expect(renderFolderPath("", at)).toBe("");
  });
});

describe("credential encryption", () => {
  test("round-trips a secret", () => {
    const stored = encryptSecret("super-secret-key", "purpose-a");
    expect(stored).not.toContain("super-secret-key");
    expect(decryptSecret(stored, "purpose-a")).toBe("super-secret-key");
  });

  test("a ciphertext is different every time", () => {
    // A deterministic ciphertext would leak that two destinations share a key.
    expect(encryptSecret("same", "p")).not.toBe(encryptSecret("same", "p"));
  });

  test("decrypting under another purpose fails rather than returning garbage", () => {
    const stored = encryptSecret("value", "purpose-a");
    expect(() => decryptSecret(stored, "purpose-b")).toThrow();
  });

  test("a tampered ciphertext is rejected", () => {
    const stored = encryptSecret("value", "p");
    const [iv, tag, cipher] = stored.split(":");
    const flipped = `${cipher.slice(0, -2)}${cipher.slice(-2) === "00" ? "11" : "00"}`;
    expect(() => decryptSecret(`${iv}:${tag}:${flipped}`, "p")).toThrow();
  });

  test("a malformed value is rejected", () => {
    expect(() => decryptSecret("not-a-ciphertext", "p")).toThrow(
      /Malformed stored secret/,
    );
  });

  test("maps encrypt per value and skip empties", () => {
    const encrypted = encryptSecretMap(
      { bucket: "b", secret: "s", blank: "", missing: undefined },
      "p",
    );
    expect(Object.keys(encrypted).sort()).toEqual(["bucket", "secret"]);
    expect(decryptSecretMap(encrypted, "p")).toEqual({
      bucket: "b",
      secret: "s",
    });
  });

  test("a hint reveals nothing about a short value", () => {
    expect(secretHint("short")).toBe("••••");
    const hint = secretHint("AKIAIOSFODNN7EXAMPLE");
    expect(hint).toBe("AKIA…MPLE");
    expect(hint).not.toContain("IOSFODNN7EXA");
  });
});

describe("backup DTOs", () => {
  test("the destination DTO never carries credentials", () => {
    const dto = toBackupDestinationDto({
      _id: "abc",
      __v: 2,
      name: "Nightly",
      provider: "r2",
      credentials: new Map([["secretAccessKey", "encrypted-blob"]]),
      credentialHints: new Map([
        ["bucket", "my-bucket"],
        ["secretAccessKey", "AKIA…MPLE"],
      ]),
    });

    const serialized = JSON.stringify(dto);
    expect(serialized).not.toContain("encrypted-blob");
    expect(dto).not.toHaveProperty("credentials");
    expect(dto).not.toHaveProperty("__v");
    // The non-secret half is shown in full so a wrong bucket is fixable.
    expect(dto.credentialHints.bucket).toBe("my-bucket");
    expect(dto.configured).toBe(true);
  });

  test("the destination DTO fills in defaults for a partial document", () => {
    const dto = toBackupDestinationDto({ _id: "x", name: "n", provider: "s3" });
    expect(dto.contents).toEqual({
      database: true,
      gallery: true,
      uploads: false,
    });
    expect(dto.schedule.cron).toBe("0 3 * * *");
    expect(dto.lastStatus).toBe("never");
  });

  test("the run DTO normalises dates and hides the provider key", () => {
    const dto = toBackupRunDto({
      _id: "r1",
      destinationId: "d1",
      status: "success",
      startedAt: new Date("2026-08-04T10:00:00.000Z"),
      remoteKey: "backups/2026/08/x.tar.gz",
    });
    expect(dto.startedAt).toBe("2026-08-04T10:00:00.000Z");
    expect(dto.finishedAt).toBeNull();
    expect(dto).not.toHaveProperty("remoteKey");
  });

  test("'I deleted old copies' and 'my copy is gone' are separate facts", () => {
    const sweeper = toBackupRunDto({ _id: "a", prunedCount: 3 });
    expect(sweeper.prunedCount).toBe(3);
    expect(sweeper.pruned).toBe(false);

    const swept = toBackupRunDto({ _id: "b", prunedAt: new Date() });
    expect(swept.prunedCount).toBe(0);
    expect(swept.pruned).toBe(true);
  });
});

describe("archive contents", () => {
  /**
   * Build an archive against a stubbed Mongo connection and a real temp
   * gallery, then read the entries back out of the tar.
   *
   * @param {object} options
   */
  async function build({ contents, galleryFiles = {} }) {
    jest.resetModules();

    const galleryDir = await fsp.mkdtemp(path.join(os.tmpdir(), "gal-"));
    for (const [name, body] of Object.entries(galleryFiles)) {
      const target = path.join(galleryDir, name);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, body);
    }

    jest.unstable_mockModule("../src/lib/logger.js", () => ({
      createLogger: () => ({
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      }),
    }));
    jest.unstable_mockModule("../src/lib/config.js", () => ({
      config: { galleryDir, uploadsDir: path.join(galleryDir, "__none__") },
    }));
    jest.unstable_mockModule("mongoose", () => ({
      default: {
        connection: {
          db: {
            collections: async () => [
              {
                collectionName: "contacts",
                find: () => ({
                  async *[Symbol.asyncIterator]() {
                    yield { _id: "1", name: "Ada" };
                    yield { _id: "2", name: "Grace" };
                  },
                }),
              },
            ],
          },
        },
      },
    }));

    const { buildBackupArchive } = await import(
      "../src/services/backupArchive.js"
    );
    const archive = await buildBackupArchive({
      contents,
      fileName: "backup.tar.gz",
    });

    const { gunzipSync } = await import("node:zlib");
    const raw = gunzipSync(await fsp.readFile(archive.filePath));

    const paths = [];
    let offset = 0;
    let manifest = null;
    while (offset + 512 <= raw.length) {
      const block = raw.subarray(offset, offset + 512);
      if (block.every((byte) => byte === 0)) break;
      const name = block.subarray(0, 100).toString("utf8").split("\0")[0];
      const prefix = block.subarray(345, 500).toString("utf8").split("\0")[0];
      const size = parseInt(
        block.subarray(124, 136).toString("utf8").trim() || "0",
        8,
      );
      const full = prefix ? `${prefix}/${name}` : name;
      paths.push(full);
      if (full === "manifest.json") {
        manifest = JSON.parse(
          raw.subarray(offset + 512, offset + 512 + size).toString("utf8"),
        );
      }
      offset += 512 + Math.ceil(size / 512) * 512;
    }

    await archive.cleanup();
    await fsp.rm(galleryDir, { recursive: true, force: true });
    return { archive, paths, manifest };
  }

  test("packs a manifest, the collections and the gallery", async () => {
    const { archive, paths, manifest } = await build({
      contents: { database: true, gallery: true },
      galleryFiles: { "a.jpg": "img", "nested/b.png": "img2" },
    });

    // The manifest is first so whoever opens this in two years can tell what
    // they have without reverse-engineering the layout.
    expect(paths[0]).toBe("manifest.json");
    expect(paths).toContain("database/contacts.ndjson");
    expect(paths).toContain("gallery/a.jpg");
    expect(paths).toContain("gallery/nested/b.png");

    expect(manifest.databaseFormat).toBe("mongodb-extended-json-ndjson");
    expect(manifest.documentCount).toBe(2);
    expect(manifest.fileCount).toBe(2);
    expect(archive.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(archive.sizeBytes).toBeGreaterThan(0);
  });

  test("honours the contents flags", async () => {
    const { paths, manifest } = await build({
      contents: { database: true, gallery: false },
      galleryFiles: { "a.jpg": "img" },
    });

    expect(paths).toContain("database/contacts.ndjson");
    expect(paths.some((entry) => entry.startsWith("gallery/"))).toBe(false);
    expect(manifest.contents.gallery).toBe(false);
  });

  test("a missing gallery directory is not an error", async () => {
    // `uploads` is pointed at a directory that does not exist: a fresh install
    // has no uploads/ yet, and that must not fail the first backup.
    const { paths } = await build({
      contents: { database: false, gallery: false, uploads: true },
    });
    expect(paths).toEqual(["manifest.json"]);
  });
});

describe("S3 request signing", () => {
  // Pointed at the local server below, as a private MinIO would be: the
  // signature is the same shape whatever host it is computed for, and this
  // way the signed request is one that actually arrived.
  let credentials;
  let calls;
  let nextResponse;
  let server;
  let port;
  let workDir;
  let filePath;

  beforeAll(async () => {
    calls = [];
    nextResponse = { status: 200, body: "" };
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
        res.writeHead(nextResponse.status, {
          "Content-Type": "application/xml",
        });
        res.end(nextResponse.body);
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = server.address().port;
    credentials = {
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      bucket: "my-backups",
      region: "eu-central-1",
      endpoint: `http://127.0.0.1:${port}`,
      allowPrivateEndpoint: true,
    };
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(async () => {
    calls = [];
    nextResponse = { status: 200, body: "" };
    workDir = await fsp.mkdtemp(path.join(os.tmpdir(), "s3-test-"));
    filePath = path.join(workDir, "archive.tar.gz");
    await fsp.writeFile(filePath, "payload");
  });

  afterEach(async () => {
    await fsp.rm(workDir, { recursive: true, force: true });
  });

  test("signs an upload with the real payload hash", async () => {
    const { uploadObject } = await import(
      "../src/services/storage/s3Client.js"
    );
    const checksum = "a".repeat(64);

    const result = await uploadObject({
      credentials,
      key: "leviro-relay/2026/08/backup.tar.gz",
      filePath,
      sizeBytes: 7,
      checksum,
    });

    expect(calls).toHaveLength(1);
    const call = calls[0];
    // Path-style addressing: every S3-compatible service supports it, while
    // virtual-host style needs per-provider DNS assumptions.
    expect(call.url).toBe("/my-backups/leviro-relay/2026/08/backup.tar.gz");
    expect(call.method).toBe("PUT");
    expect(call.body).toBe("payload");
    // Never UNSIGNED-PAYLOAD: a truncated upload has to fail the signature
    // check rather than land as a corrupt backup.
    expect(call.headers["x-amz-content-sha256"]).toBe(checksum);
    expect(call.headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/\d{8}\/eu-central-1\/s3\/aws4_request, SignedHeaders=[a-z0-9;-]+, Signature=[0-9a-f]{64}$/,
    );
    expect(result.key).toBe("leviro-relay/2026/08/backup.tar.gz");
  });

  test("every signed header is listed, in order", async () => {
    const { uploadObject } = await import(
      "../src/services/storage/s3Client.js"
    );
    await uploadObject({
      credentials,
      key: "k",
      filePath,
      sizeBytes: 7,
      checksum: "b".repeat(64),
    });

    const signed = /SignedHeaders=([^,]+)/
      .exec(calls[0].headers.authorization)[1]
      .split(";");
    expect(signed).toEqual([...signed].sort());
    expect(signed).toEqual([
      "content-length",
      "content-type",
      "host",
      "x-amz-content-sha256",
      "x-amz-date",
    ]);
  });

  test("a different payload produces a different signature", async () => {
    const { uploadObject } = await import(
      "../src/services/storage/s3Client.js"
    );
    const signatureFor = async (checksum) => {
      calls = [];
      await uploadObject({
        credentials,
        key: "k",
        filePath,
        sizeBytes: 7,
        checksum,
      });
      return /Signature=([0-9a-f]+)/.exec(calls[0].headers.authorization)[1];
    };

    expect(await signatureFor("c".repeat(64))).not.toBe(
      await signatureFor("d".repeat(64)),
    );
  });

  test("a custom endpoint (R2, MinIO) replaces the AWS host", async () => {
    const { testConnection } = await import(
      "../src/services/storage/s3Client.js"
    );
    await testConnection({ ...credentials, region: "auto" });
    expect(calls[0].headers.host).toBe(`127.0.0.1:${port}`);
    expect(calls[0].headers.authorization).toContain("/auto/s3/");
  });

  test("an error response surfaces the provider's own message", async () => {
    nextResponse = {
      status: 404,
      body: "<Error><Code>NoSuchBucket</Code><Message>The specified bucket does not exist</Message></Error>",
    };
    const { testConnection } = await import(
      "../src/services/storage/s3Client.js"
    );
    await expect(testConnection(credentials)).rejects.toThrow(
      /The specified bucket does not exist/,
    );
  });
});

describe("tar archive", () => {
  const BLOCK = 512;

  /**
   * Read the entry headers back out of an uncompressed tar buffer, so the test
   * checks the bytes a restore tool would actually see rather than trusting
   * the writer's own bookkeeping.
   *
   * @param {Buffer} buffer
   */
  function readEntries(buffer) {
    const entries = [];
    let offset = 0;
    while (offset + BLOCK <= buffer.length) {
      const block = buffer.subarray(offset, offset + BLOCK);
      if (block.every((byte) => byte === 0)) break;

      const readField = (start, length) =>
        block
          .subarray(start, start + length)
          .toString("utf8")
          .split("\0")[0];

      const name = readField(0, 100);
      const prefix = readField(345, 155);
      const size = parseInt(readField(124, 12).trim() || "0", 8);
      const stored = parseInt(readField(148, 8).trim() || "0", 8);

      // Recompute the checksum the way a reader does: header bytes with the
      // checksum field itself treated as spaces.
      const copy = Buffer.from(block);
      copy.write(" ".repeat(8), 148, 8, "utf8");
      let sum = 0;
      for (const byte of copy) sum += byte;

      entries.push({
        path: prefix ? `${prefix}/${name}` : name,
        size,
        checksumValid: sum === stored,
        body: buffer
          .subarray(offset + BLOCK, offset + BLOCK + size)
          .toString("utf8"),
      });
      offset += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    }
    return entries;
  }

  let workDir;
  afterEach(async () => {
    if (workDir) await fsp.rm(workDir, { recursive: true, force: true });
    workDir = null;
  });

  test("writes readable ustar entries for buffers and files", async () => {
    workDir = await fsp.mkdtemp(path.join(os.tmpdir(), "tar-test-"));
    const sourcePath = path.join(workDir, "media.bin");
    await fsp.writeFile(sourcePath, "x".repeat(1000));
    const archivePath = path.join(workDir, "out.tar.gz");

    await writeTarGz(
      [
        {
          path: "database/contacts.ndjson",
          buffer: Buffer.from('{"a":1}\n'),
        },
        { path: "gallery/media.bin", sourcePath, size: 1000 },
      ],
      createWriteStream(archivePath),
    );

    const { gunzipSync } = await import("node:zlib");
    const entries = readEntries(gunzipSync(await fsp.readFile(archivePath)));

    expect(entries.map((entry) => entry.path)).toEqual([
      "database/contacts.ndjson",
      "gallery/media.bin",
    ]);
    expect(entries.every((entry) => entry.checksumValid)).toBe(true);
    expect(entries[0].body).toBe('{"a":1}\n');
    expect(entries[1].size).toBe(1000);
  });

  test("a path too long to split is rejected, not truncated", async () => {
    workDir = await fsp.mkdtemp(path.join(os.tmpdir(), "tar-test-"));
    const archivePath = path.join(workDir, "out.tar.gz");
    // A single 300-character segment cannot fit ustar's name/prefix fields.
    await expect(
      writeTarGz(
        [{ path: "z".repeat(300), buffer: Buffer.from("x") }],
        createWriteStream(archivePath),
      ),
    ).rejects.toThrow(/too long/i);
  });
});
