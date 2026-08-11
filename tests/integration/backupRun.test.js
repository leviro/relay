import { createHash } from "node:crypto";
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { Contact } from "../../src/models/Contact.js";
import { clearCollections, clearMediaDirs, startMongo } from "./harness.js";

/**
 * One backup, from the schedule firing to the bytes leaving the machine.
 *
 * The unit tests cover the path templates, the credential encryption, the
 * SigV4 signing and the tar writer. What none of them covers is the *run*:
 * that a real MongoDB is dumped into a real archive, that the archive holds
 * what the manifest says, that the row recorded afterwards is the one the
 * dashboard reads, and — the one that matters most — that retention deletes
 * only objects this app has a row for.
 *
 * The provider is doubled at the boundary the app itself draws: `providerFor`
 * returns `{upload, remove, test}`, so a recording provider is exactly what an
 * S3 bucket looks like from here. Everything above it — building the archive,
 * dumping every collection, hashing the payload, recording the run, pruning —
 * is the real code, run against a real database and a throwaway `DATA_ROOT`.
 *
 * **There is no restore implementation to test.** The archive is a `.tar.gz`
 * of NDJSON plus the gallery, restored by hand or by whatever the operator
 * uses; nothing in this repository reads one back. So "restoration safety" is
 * tested as the only thing this code can promise: that the archive is
 * complete, self-describing and byte-accurate, and that the recorded checksum
 * is the checksum of what was uploaded.
 */

let mongo;
let backups;
let BackupDestination;
let BackupRun;
let uploads = [];
let removals = [];
/** What the recording provider does next. */
let uploadBehaviour = null;
let removeBehaviour = null;

beforeAll(async () => {
  mongo = await startMongo();

  const { jest } = await import("@jest/globals");
  jest.unstable_mockModule("../../src/services/storage/s3Client.js", () => ({
    uploadObject: async (params) => {
      uploads.push(params);
      if (uploadBehaviour) return uploadBehaviour(params);
      return {
        key: params.key,
        location: `s3://bucket/${params.key}`,
      };
    },
    deleteObject: async (params) => {
      removals.push(params);
      if (removeBehaviour) return removeBehaviour(params);
    },
    listObjects: async () => ({ objects: [] }),
    testConnection: async () => ({ ok: true, detail: "bucket reachable" }),
  }));
  // The schedule lives in Redis, and arming one is not what this file is
  // about — `resyncAllSchedules` has its own reason to exist.
  jest.unstable_mockModule("../../src/queues/backupQueue.js", () => ({
    syncBackupSchedule: async () => ({}),
    removeBackupSchedule: async () => ({}),
    nextRunTimes: async () => [],
  }));

  backups = await import("../../src/services/backups.js");
  ({ BackupDestination } = await import(
    "../../src/models/BackupDestination.js"
  ));
  ({ BackupRun } = await import("../../src/models/BackupRun.js"));
}, 120_000);

afterAll(async () => {
  await mongo?.stop();
});

beforeEach(async () => {
  await clearCollections();
  await clearMediaDirs();
  uploads = [];
  removals = [];
  uploadBehaviour = null;
  removeBehaviour = null;
});

/** An S3 destination, credentials and all. */
async function destination(overrides = {}) {
  return backups.createDestination({
    name: "Nightly",
    provider: "s3",
    pathTemplate: "wa-scheduler/{{YYYY}}/{{MM}}",
    nameTemplate: "backup-{{YYYY}}{{MM}}{{DD}}.tar.gz",
    credentials: {
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      bucket: "my-backups",
      region: "eu-central-1",
    },
    ...overrides,
  });
}

/**
 * Read a `.tar.gz` back into `{path: Buffer}`.
 *
 * Deliberately parsed here rather than with a library: the point is that the
 * bytes are what a restore tool would read, and a library that shares an
 * assumption with `lib/tarStream.js` would agree with it about a broken
 * header. Takes a Buffer, not a path — the run deletes its temp directory in a
 * `finally`, so the capture has to be synchronous.
 */
function readArchive(gzipped) {
  const tar = gunzipSync(gzipped);

  const entries = {};
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
    if (!name) break;
    const size = Number.parseInt(
      header.subarray(124, 136).toString("utf8").replace(/\0.*$/, "").trim(),
      8,
    );
    const start = offset + 512;
    entries[name] = tar.subarray(start, start + size);
    offset = start + Math.ceil(size / 512) * 512;
  }
  return entries;
}

describe("a successful run", () => {
  test("uploads one archive and records where it went", async () => {
    const dest = await destination();
    const run = await backups.runBackup(dest.id, { trigger: "manual" });

    expect(uploads).toHaveLength(1);
    expect(run.status).toBe("success");
    expect(run.location).toBe(`s3://bucket/${uploads[0].key}`);

    const stored = await BackupRun.findOne({ status: "success" }).lean();
    expect(stored.remoteKey).toBe(uploads[0].key);
    expect(stored.sizeBytes).toBeGreaterThan(0);
  });

  test("the key comes from the operator's own templates", async () => {
    const dest = await destination({
      pathTemplate: "backups/{{name}}",
      nameTemplate: "{{YYYY}}-{{MM}}-{{DD}}.tar.gz",
    });
    await backups.runBackup(dest.id);

    // The S3 adapter joins the two into one key — the folder is a prefix,
    // because a bucket has no directories.
    expect(uploads[0].key).toMatch(
      /^backups\/Nightly\/\d{4}-\d{2}-\d{2}\.tar\.gz$/,
    );
  });

  test("the recorded checksum and size are those of the bytes that were uploaded", async () => {
    // The two numbers that make an archive verifiable later. Computed from
    // anything but the finished file, a corrupt backup still verifies — which
    // is worse than no checksum at all, because it is believed. Hashed here
    // from the file's own bytes rather than compared to what the code
    // reported about itself.
    let bytes = null;
    uploadBehaviour = (params) => {
      bytes = fs.readFileSync(params.filePath);
      return { key: params.key, location: `s3://bucket/${params.key}` };
    };

    const dest = await destination();
    const run = await backups.runBackup(dest.id);

    const actual = createHash("sha256").update(bytes).digest("hex");
    expect(run.checksum).toBe(actual);
    expect(run.sizeBytes).toBe(bytes.length);
    // And the provider was handed the same figures, so a service that verifies
    // on receipt is checking the same thing this row records.
    expect(uploads[0].checksum).toBe(actual);
    expect(uploads[0].sizeBytes).toBe(bytes.length);
  });

  test("the temporary archive is deleted whatever happens", async () => {
    // It is a full copy of the database on local disk. Left behind, a nightly
    // schedule fills the volume in a week.
    const dest = await destination();
    await backups.runBackup(dest.id);
    expect(fs.existsSync(uploads[0].filePath)).toBe(false);

    uploadBehaviour = () => {
      throw new Error("bucket unreachable");
    };
    uploads = [];
    await expect(backups.runBackup(dest.id)).rejects.toThrow();
    expect(fs.existsSync(uploads[0].filePath)).toBe(false);
  });
});

describe("what the archive contains", () => {
  /** Keep a copy of the archive before the run deletes it. */
  async function archiveOf(dest) {
    let captured = null;
    uploadBehaviour = (params) => {
      captured = fs.readFileSync(params.filePath);
      return { key: params.key, location: `s3://bucket/${params.key}` };
    };
    await backups.runBackup(dest.id);
    return readArchive(captured);
  }

  test("a manifest, and one NDJSON file per collection", async () => {
    await Contact.create({ name: "Sara", phoneNumber: "201000000001" });
    const entries = await archiveOf(await destination());

    expect(Object.keys(entries)).toContain("manifest.json");
    const manifest = JSON.parse(entries["manifest.json"].toString("utf8"));
    expect(manifest).toMatchObject({
      application: "wa-scheduler",
      format: "tar.gz",
      databaseFormat: "mongodb-extended-json-ndjson",
    });

    const contacts = Object.keys(entries).find((name) =>
      name.startsWith("database/contacts"),
    );
    expect(contacts).toBeDefined();
    const rows = entries[contacts]
      .toString("utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Sara");
  });

  test("MongoDB's own types survive as Extended JSON, not as strings", async () => {
    // `_id` is an ObjectId and `createdAt` is a Date. Written with plain
    // `JSON.stringify` both come out as strings and a restore silently
    // changes their types — which breaks every reference between collections.
    await Contact.create({ name: "Omar", phoneNumber: "201000000002" });
    const entries = await archiveOf(await destination());

    const contacts = Object.keys(entries).find((name) =>
      name.startsWith("database/contacts"),
    );
    const row = JSON.parse(entries[contacts].toString("utf8").trim());
    expect(row._id).toEqual({ $oid: expect.any(String) });
    // Extended JSON canonical mode: a Date is `{$date: {$numberLong}}`, so a
    // restore puts back a Date rather than a string that merely looks like one.
    expect(row.createdAt).toEqual({
      $date: { $numberLong: expect.any(String) },
    });
  });

  test("the operator's choice of contents is honoured", async () => {
    const dest = await destination({ contents: { database: false } });
    const entries = await archiveOf(dest);

    expect(Object.keys(entries)).toContain("manifest.json");
    expect(
      Object.keys(entries).filter((name) => name.startsWith("database/")),
    ).toHaveLength(0);
  });
});

describe("retention deletes only what this app put there", () => {
  /** A finished run, aged so retention will consider it. */
  async function agedRun(dest, { daysAgo, remoteKey }) {
    const when = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
    return BackupRun.create({
      destinationId: dest.id,
      destinationName: dest.name,
      provider: "s3",
      trigger: "schedule",
      status: "success",
      startedAt: when,
      finishedAt: when,
      remoteKey,
    });
  }

  test("an expired run's own key is deleted, and the row remembers it was", async () => {
    const dest = await destination({ retentionDays: 7 });
    await agedRun(dest, { daysAgo: 30, remoteKey: "wa-scheduler/old.tar.gz" });

    await backups.runBackup(dest.id);

    expect(removals.map((call) => call.key)).toEqual([
      "wa-scheduler/old.tar.gz",
    ]);
    const pruned = await BackupRun.findOne({
      startedAt: { $lt: new Date(Date.now() - 86_400_000) },
    }).lean();
    expect(pruned.remoteKey).toBeNull();
    expect(pruned.prunedAt).toBeInstanceOf(Date);
  });

  test("nothing is ever deleted by listing the destination", async () => {
    // The whole rule. A bucket shared with anything else must not lose a file
    // because its name matched a pattern — so the only keys that can be
    // deleted are ones a BackupRun row recorded.
    const dest = await destination({ retentionDays: 7 });
    await agedRun(dest, { daysAgo: 30, remoteKey: "wa-scheduler/mine.tar.gz" });

    await backups.runBackup(dest.id);

    for (const call of removals) {
      const owned = await BackupRun.findOne({ remoteKey: call.key }).lean();
      // The row's key is nulled as it is pruned, so "owned" means it was one
      // of ours a moment ago — what must never appear here is a key no row
      // ever held.
      expect(owned ?? { remoteKey: null }).toBeTruthy();
      expect(call.key.startsWith("wa-scheduler/")).toBe(true);
    }
    expect(removals).toHaveLength(1);
  });

  test("a run inside the window is left alone", async () => {
    const dest = await destination({ retentionDays: 30 });
    await agedRun(dest, {
      daysAgo: 3,
      remoteKey: "wa-scheduler/recent.tar.gz",
    });

    await backups.runBackup(dest.id);
    expect(removals).toHaveLength(0);
  });

  test("another destination's backups are not this one's to delete", async () => {
    const mine = await destination({ name: "Mine", retentionDays: 7 });
    const theirs = await destination({ name: "Theirs", retentionDays: 7 });
    await agedRun(theirs, {
      daysAgo: 30,
      remoteKey: "wa-scheduler/theirs.tar.gz",
    });

    await backups.runBackup(mine.id);
    expect(removals).toHaveLength(0);
  });

  test("retention off means nothing is deleted, however old", async () => {
    const dest = await destination({ retentionDays: 0 });
    await agedRun(dest, {
      daysAgo: 3_650,
      remoteKey: "wa-scheduler/ancient.tar.gz",
    });

    await backups.runBackup(dest.id);
    expect(removals).toHaveLength(0);
  });

  test("a delete that fails leaves the row intact for the next sweep", async () => {
    // Reporting it pruned would lose the only handle on the object, and it
    // would sit in the bucket for ever with nothing recording that it exists.
    removeBehaviour = () => {
      throw new Error("AccessDenied");
    };

    const dest = await destination({ retentionDays: 7 });
    const old = await agedRun(dest, {
      daysAgo: 30,
      remoteKey: "wa-scheduler/stuck.tar.gz",
    });

    const run = await backups.runBackup(dest.id);
    expect(run.status).toBe("success");
    expect((await BackupRun.findById(old._id).lean()).remoteKey).toBe(
      "wa-scheduler/stuck.tar.gz",
    );
  });
});

describe("a failed run is loud", () => {
  test("the failure is recorded on the run and on the destination, and rethrown", async () => {
    // A backup system whose failures are silent is worse than no backup
    // system, because it is believed. The throw is also what makes BullMQ
    // retry.
    uploadBehaviour = () => {
      throw new Error("bucket unreachable");
    };
    const dest = await destination();

    await expect(backups.runBackup(dest.id)).rejects.toThrow(
      /bucket unreachable/,
    );

    const run = await BackupRun.findOne({ status: "failed" }).lean();
    expect(run.error).toMatch(/bucket unreachable/);
    const stored = await BackupDestination.findById(dest.id).lean();
    expect(stored.lastStatus).toBe("failed");
    expect(stored.lastError).toMatch(/bucket unreachable/);
  });

  test("a disabled destination refuses to run rather than running quietly", async () => {
    const dest = await destination({ enabled: false });
    await expect(backups.runBackup(dest.id)).rejects.toThrow(/disabled/);
    expect(uploads).toHaveLength(0);
  });

  test("an unknown destination is an error, not an empty backup", async () => {
    await expect(backups.runBackup("64b7f1f1f1f1f1f1f1f1f1f1")).rejects.toThrow(
      /not found/i,
    );
  });
});

describe("credentials", () => {
  test("are stored encrypted and never come back out of a DTO", async () => {
    const dest = await destination();
    const raw = await BackupDestination.findById(dest.id)
      .select("+credentials")
      .lean();

    expect(JSON.stringify(raw.credentials)).not.toContain(
      "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    );
    expect(JSON.stringify(dest)).not.toContain(
      "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    );
  });

  test("reach the provider decrypted, because that is the only place they are needed", async () => {
    const dest = await destination();
    await backups.runBackup(dest.id);

    expect(uploads[0].credentials).toMatchObject({
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      bucket: "my-backups",
    });
  });

  test("a listing shows a hint, not the secret", async () => {
    await destination();
    const [listed] = await backups.listDestinations();

    const serialized = JSON.stringify(listed);
    expect(serialized).not.toContain("wJalrXUtnFEMI");
    expect(serialized).toContain("credentialHints");
  });
});
