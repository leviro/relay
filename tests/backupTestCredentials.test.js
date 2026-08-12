import { jest } from "@jest/globals";

/**
 * Testing credentials that have not been saved yet.
 *
 * The interesting case is the *edit*: the form is never given the stored
 * secrets — only a four-and-four hint — so a test of "the bucket I just
 * changed" arrives with no access key. If the blank field were sent through as
 * a blank, every edit's test would fail against credentials that are perfectly
 * fine, and the button would teach the operator to ignore it.
 */

const findById = jest.fn();
const s3Test = jest.fn(async () => ({ ok: true, detail: "Bucket reachable" }));
const driveTest = jest.fn(async () => ({
  ok: true,
  detail: "Drive reachable",
}));

jest.unstable_mockModule("../src/models/BackupDestination.js", () => ({
  BackupDestination: {
    findById,
    create: jest.fn(),
    findByIdAndDelete: jest.fn(),
    find: jest.fn(),
  },
}));
// The queue opens a live BullMQ/Redis connection at import time; this suite is
// about a pure credential merge and has no business starting one.
jest.unstable_mockModule("../src/queues/backupQueue.js", () => ({
  nextRunTimes: () => [],
  removeBackupSchedule: jest.fn(),
  syncBackupSchedule: jest.fn(),
  enqueueBackupNow: jest.fn(),
}));
jest.unstable_mockModule("../src/models/AuditLog.js", () => ({
  writeAudit: jest.fn(),
  AuditLog: { create: jest.fn(), find: jest.fn() },
}));
jest.unstable_mockModule("../src/models/BackupRun.js", () => ({
  BackupRun: { find: jest.fn(), create: jest.fn(), countDocuments: jest.fn() },
}));
jest.unstable_mockModule("../src/services/storage/s3Client.js", () => ({
  default: { testConnection: s3Test },
  testConnection: s3Test,
  uploadObject: jest.fn(),
  deleteObject: jest.fn(),
}));
jest.unstable_mockModule("../src/services/storage/googleDrive.js", () => ({
  default: { testConnection: driveTest },
  testConnection: driveTest,
  uploadFile: jest.fn(),
  deleteFile: jest.fn(),
}));

const { testCredentials } = await import("../src/services/backups.js");
const { encryptSecretMap } = await import("../src/lib/secretCrypto.js");
const { CREDENTIAL_PURPOSE } = await import("../src/services/backups.js");

/** A saved R2 destination, with its credentials encrypted the way Mongo has them. */
function storedDestination(credentials) {
  return {
    _id: "dest1",
    provider: "r2",
    credentials: encryptSecretMap(credentials, CREDENTIAL_PURPOSE),
  };
}

function mockStored(doc) {
  findById.mockReturnValue({
    select: () => ({ lean: async () => doc }),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("without an id — the create form", () => {
  test("tests exactly what was typed", async () => {
    const result = await testCredentials({
      provider: "r2",
      credentials: {
        accessKeyId: "AKIA",
        secretAccessKey: "shhh",
        bucket: "backups",
        endpoint: "https://acct.r2.cloudflarestorage.com",
      },
    });

    expect(result).toEqual({ ok: true, detail: "Bucket reachable" });
    expect(s3Test).toHaveBeenCalledWith(
      expect.objectContaining({ accessKeyId: "AKIA", bucket: "backups" }),
    );
  });

  test("refuses a provider it does not have a client for", async () => {
    await expect(
      testCredentials({ provider: "dropbox", credentials: {} }),
    ).rejects.toThrow(/provider/i);
  });

  test("drops fields that are not part of the provider's shape", async () => {
    // Mass assignment: the body is operator-supplied, and only the fields this
    // provider declares may reach the client.
    await testCredentials({
      provider: "r2",
      credentials: { accessKeyId: "AKIA", refreshToken: "not-mine" },
    });
    expect(s3Test.mock.calls[0][0]).not.toHaveProperty("refreshToken");
  });
});

describe("with an id — the edit form", () => {
  test("a blank secret falls back to the stored one", async () => {
    mockStored(
      storedDestination({
        accessKeyId: "STORED_KEY",
        secretAccessKey: "STORED_SECRET",
        bucket: "old-bucket",
      }),
    );

    // What the edit form actually sends: a changed bucket, and empty strings
    // for the two secrets it was never given.
    await testCredentials({
      id: "dest1",
      provider: "r2",
      credentials: {
        accessKeyId: "",
        secretAccessKey: "",
        bucket: "new-bucket",
      },
    });

    expect(s3Test).toHaveBeenCalledWith(
      expect.objectContaining({
        accessKeyId: "STORED_KEY",
        secretAccessKey: "STORED_SECRET",
        // The typed value still wins where one was typed.
        bucket: "new-bucket",
      }),
    );
  });

  test("a re-typed secret overrides the stored one", async () => {
    mockStored(storedDestination({ accessKeyId: "OLD", bucket: "b" }));

    await testCredentials({
      id: "dest1",
      provider: "r2",
      credentials: { accessKeyId: "NEW" },
    });

    expect(s3Test.mock.calls[0][0].accessKeyId).toBe("NEW");
  });

  test("switching provider does not carry the old secrets across", async () => {
    // An S3 key is meaningless to Drive; reusing it would test something the
    // operator never described.
    mockStored(storedDestination({ accessKeyId: "OLD", bucket: "b" }));

    await testCredentials({
      id: "dest1",
      provider: "gdrive",
      credentials: { clientId: "id", clientSecret: "secret" },
    });

    expect(driveTest).toHaveBeenCalledWith(
      expect.not.objectContaining({ accessKeyId: "OLD" }),
    );
  });

  test("an unknown id is an error, not a silent unsaved test", async () => {
    mockStored(null);
    await expect(
      testCredentials({ id: "missing", provider: "r2", credentials: {} }),
    ).rejects.toThrow(/not found/i);
  });
});
