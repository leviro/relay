/**
 * Backup destinations: configuration, credential handling, and running a
 * backup end to end.
 *
 * The shape of a run is the same for every provider — build one archive, put
 * it somewhere, record what happened, prune what has aged out — so the
 * provider-specific parts are three functions behind {@link providerFor} and
 * nothing above them branches on `provider`.
 *
 * Retention deletes by **recorded key**, never by listing the destination and
 * matching names. The app only ever removes objects it has a BackupRun row
 * for, so a bucket or Drive folder shared with anything else cannot lose a
 * file to a pattern that happened to match.
 */

import {
  BACKUP_CREDENTIAL_FIELDS,
  toBackupDestinationDto,
  toBackupDestinationDtoList,
  toBackupRunDtoList,
} from "../dto/index.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { renderFileName, renderFolderPath } from "../lib/pathTemplate.js";
import { validateRegion } from "../lib/s3Region.js";
import {
  decryptSecretMap,
  encryptSecretMap,
  secretHint,
} from "../lib/secretCrypto.js";
import { writeAudit } from "../models/AuditLog.js";
import { BackupDestination } from "../models/BackupDestination.js";
import { BackupRun } from "../models/BackupRun.js";
import {
  nextRunTimes,
  removeBackupSchedule,
  syncBackupSchedule,
} from "../queues/backupQueue.js";
import { buildBackupArchive } from "./backupArchive.js";
import * as googleDrive from "./storage/googleDrive.js";
import * as s3Client from "./storage/s3Client.js";

/**
 * A region that cannot be one must not be saved: it would only fail later,
 * at 3am, when the run signs a request for a hostname the region bent out of
 * shape. `endpointOf` checks again at use time; this is the fail-fast half,
 * at the point the operator can still fix the value.
 *
 * @param {string} provider
 * @param {Record<string, string>} credentials
 */
function validateRegionFor(provider, credentials) {
  if (provider === "s3" || provider === "r2") {
    validateRegion(credentials.region);
  }
}

const logger = createLogger("backups");

/** scrypt salt for every credential this module stores. */
export const CREDENTIAL_PURPOSE = "backup-destination-credentials";

/**
 * Which credential fields are secrets. Everything else (bucket, region,
 * endpoint, folder id) is still encrypted at rest, but is shown back to the
 * operator in full so a misconfigured bucket name is something they can see
 * and fix rather than guess at.
 */
const SECRET_FIELDS = {
  s3: new Set(["accessKeyId", "secretAccessKey"]),
  r2: new Set(["accessKeyId", "secretAccessKey"]),
  gdrive: new Set(["clientSecret", "refreshToken"]),
};

/**
 * @param {string} provider
 * @returns {{
 *   upload: (params: object) => Promise<{key: string, location: string}>,
 *   remove: (params: object) => Promise<void>,
 *   test: (credentials: object) => Promise<{ok: true, detail: string}>
 * }}
 */
function providerFor(provider) {
  if (provider === "gdrive") {
    return {
      upload: ({ credentials, folderPath, fileName, filePath, sizeBytes }) =>
        googleDrive.uploadFile({
          credentials,
          folderPath,
          fileName,
          filePath,
          sizeBytes,
        }),
      remove: ({ credentials, key }) =>
        googleDrive.deleteFile({ credentials, key }),
      test: googleDrive.testConnection,
    };
  }
  // S3 and R2 speak the same API; only the endpoint differs, and that is a
  // credential field rather than a code path.
  return {
    upload: ({
      credentials,
      folderPath,
      fileName,
      filePath,
      sizeBytes,
      checksum,
    }) =>
      s3Client.uploadObject({
        credentials,
        key: folderPath ? `${folderPath}/${fileName}` : fileName,
        filePath,
        sizeBytes,
        checksum,
      }),
    remove: ({ credentials, key }) =>
      s3Client.deleteObject({ credentials, key }),
    test: s3Client.testConnection,
  };
}

/**
 * Non-secret preview values for the UI, per field.
 *
 * @param {string} provider
 * @param {Record<string, string>} values plaintext
 * @returns {Record<string, string>}
 */
function hintsFor(provider, values) {
  const secrets = SECRET_FIELDS[provider] ?? new Set();
  const hints = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === "") continue;
    hints[key] = secrets.has(key) ? secretHint(value) : String(value);
  }
  return hints;
}

/**
 * @param {object} doc a destination loaded with `+credentials`
 * @returns {Record<string, string>} plaintext credentials
 */
function credentialsOf(doc) {
  const stored =
    doc.credentials instanceof Map
      ? Object.fromEntries(doc.credentials)
      : (doc.credentials ?? {});
  return decryptSecretMap(stored, CREDENTIAL_PURPOSE);
}

/**
 * Every configured destination, with the next scheduled run for each.
 *
 * @returns {Promise<object[]>}
 */
export async function listDestinations() {
  const [docs, nextRuns] = await Promise.all([
    BackupDestination.find({}).sort({ createdAt: -1 }).lean(),
    nextRunTimes(),
  ]);
  return toBackupDestinationDtoList(docs).map((dto) => ({
    ...dto,
    nextRunAt: nextRuns[dto.id] ?? null,
  }));
}

/**
 * @param {string} id
 * @returns {Promise<object|null>}
 */
export async function getDestination(id) {
  const doc = await BackupDestination.findById(id).lean();
  return toBackupDestinationDto(doc);
}

/**
 * Only the fields a given provider understands, so a payload cannot smuggle
 * an S3 secret onto a Drive destination.
 *
 * @param {string} provider
 * @param {Record<string, unknown>} input
 * @returns {Record<string, string>}
 */
function pickCredentials(provider, input) {
  const allowed = BACKUP_CREDENTIAL_FIELDS[provider] ?? [];
  const picked = {};
  for (const field of allowed) {
    const value = input?.[field];
    if (value !== undefined && value !== null && value !== "") {
      picked[field] = String(value);
    }
  }
  return picked;
}

/**
 * @param {object} input
 * @param {string} [actor]
 * @returns {Promise<object>} the destination DTO
 */
export async function createDestination(input, actor = "admin") {
  const provider = input.provider;
  if (!["gdrive", "s3", "r2"].includes(provider)) {
    throw new Error("Unknown backup provider");
  }
  const credentials = pickCredentials(provider, input.credentials);
  validateRegionFor(provider, credentials);

  const doc = await BackupDestination.create({
    name: input.name,
    provider,
    enabled: input.enabled !== false,
    pathTemplate: input.pathTemplate || undefined,
    nameTemplate: input.nameTemplate || undefined,
    contents: input.contents,
    schedule: input.schedule,
    retentionDays: input.retentionDays,
    credentials: encryptSecretMap(credentials, CREDENTIAL_PURPOSE),
    credentialHints: hintsFor(provider, credentials),
    createdBy: actor,
  });

  await syncBackupSchedule(doc);
  await writeAudit({
    user: actor,
    action: "backup.destination.create",
    category: "settings",
    result: "success",
    details: { destinationId: String(doc._id), provider, name: doc.name },
  });

  return toBackupDestinationDto(doc.toObject());
}

/**
 * Update a destination. Credentials are merged, not replaced: a form that
 * leaves the secret field blank means "keep the stored one", which is the only
 * way to edit a bucket name without re-typing a key the UI never showed.
 *
 * @param {string} id
 * @param {object} input
 * @param {string} [actor]
 * @returns {Promise<object>}
 */
export async function updateDestination(id, input, actor = "admin") {
  const existing = await BackupDestination.findById(id).select("+credentials");
  if (!existing) throw new Error("Backup destination not found");

  const provider = input.provider || existing.provider;
  const incoming = pickCredentials(provider, input.credentials);
  const merged = { ...credentialsOf(existing.toObject()), ...incoming };
  validateRegionFor(provider, merged);

  existing.set({
    name: input.name ?? existing.name,
    provider,
    enabled: input.enabled ?? existing.enabled,
    pathTemplate: input.pathTemplate ?? existing.pathTemplate,
    nameTemplate: input.nameTemplate ?? existing.nameTemplate,
    contents: input.contents ?? existing.contents,
    schedule: input.schedule ?? existing.schedule,
    retentionDays: input.retentionDays ?? existing.retentionDays,
    credentials: encryptSecretMap(merged, CREDENTIAL_PURPOSE),
    credentialHints: hintsFor(provider, merged),
  });
  await existing.save();

  await syncBackupSchedule(existing);
  await writeAudit({
    user: actor,
    action: "backup.destination.update",
    category: "settings",
    result: "success",
    details: { destinationId: id, provider, name: existing.name },
  });

  return toBackupDestinationDto(existing.toObject());
}

/**
 * @param {string} id
 * @param {string} [actor]
 * @returns {Promise<void>}
 */
export async function deleteDestination(id, actor = "admin") {
  const doc = await BackupDestination.findByIdAndDelete(id).lean();
  if (!doc) throw new Error("Backup destination not found");
  await removeBackupSchedule(id);
  // Run history is kept: deleting the destination should not erase the record
  // of whether backups were succeeding.
  await writeAudit({
    user: actor,
    action: "backup.destination.delete",
    category: "settings",
    result: "success",
    details: { destinationId: id, name: doc.name },
  });
}

/**
 * Prove a destination's credentials work, without writing anything.
 *
 * @param {string} id
 * @returns {Promise<{ok: true, detail: string}>}
 */
export async function testDestination(id) {
  const doc = await BackupDestination.findById(id)
    .select("+credentials")
    .lean();
  if (!doc) throw new Error("Backup destination not found");
  return providerFor(doc.provider).test(credentialsOf(doc));
}

/**
 * Test credentials that have not been saved yet.
 *
 * The point of this over `testDestination` is *when* it can be called: a wrong
 * key or a mistyped endpoint is otherwise only discovered at 3am, by a
 * scheduled run, hours after the form was filled in.
 *
 * `id` is optional and is what makes the button work while **editing** too.
 * The form never receives the stored secrets — only a four-and-four hint — so
 * a test of "the bucket I just changed" has no access key to send. Merging
 * over the stored credentials, exactly the way `updateDestination` does, makes
 * a blank secret field mean "keep the stored one" here as well; without it the
 * button would fail on every edit that did not re-type the key.
 *
 * Nothing is written, and nothing is uploaded — the provider's own `test`
 * performs a read.
 *
 * @param {{provider?: string, credentials?: object, id?: string}} input
 * @returns {Promise<{ok: true, detail: string}>}
 */
export async function testCredentials({ provider, credentials, id } = {}) {
  let stored = {};
  let resolvedProvider = provider;

  if (typeof id === "string" && id) {
    const existing = await BackupDestination.findById(id)
      .select("+credentials")
      .lean();
    if (!existing) throw new Error("Backup destination not found");
    // Only reuse the stored secrets while the provider is unchanged: an S3 key
    // is meaningless to Google Drive, and silently carrying one across would
    // test something the operator never described.
    if (!resolvedProvider || resolvedProvider === existing.provider) {
      resolvedProvider = existing.provider;
      stored = credentialsOf(existing);
    }
  }

  if (!["gdrive", "s3", "r2"].includes(resolvedProvider)) {
    throw new Error("Unknown backup provider");
  }

  const merged = {
    ...stored,
    ...pickCredentials(resolvedProvider, credentials),
  };
  return providerFor(resolvedProvider).test(merged);
}

/**
 * @param {{destinationId?: string, limit?: number}} [options]
 * @returns {Promise<{runs: object[], total: number}>}
 */
export async function listRuns({ destinationId, limit = 50 } = {}) {
  const filter =
    typeof destinationId === "string" && destinationId ? { destinationId } : {};
  const [docs, total] = await Promise.all([
    BackupRun.find(filter).sort({ startedAt: -1 }).limit(limit).lean(),
    BackupRun.countDocuments(filter),
  ]);
  return { runs: toBackupRunDtoList(docs), total };
}

/**
 * Delete the copies that have aged past the destination's retention window.
 *
 * Only runs this app recorded a `remoteKey` for are considered, and a delete
 * that fails leaves the row alone so the next sweep tries again rather than
 * losing track of an object forever.
 *
 * @param {object} destination loaded with `+credentials`
 * @param {Record<string, string>} credentials
 * @returns {Promise<number>} how many copies were removed
 */
async function pruneOldBackups(destination, credentials) {
  const days = Number(destination.retentionDays) || 0;
  if (days <= 0) return 0;

  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const stale = await BackupRun.find({
    destinationId: destination._id,
    status: "success",
    remoteKey: { $ne: null },
    startedAt: { $lt: cutoff },
  })
    .sort({ startedAt: 1 })
    .lean();

  const { remove } = providerFor(destination.provider);
  let removed = 0;
  for (const run of stale) {
    try {
      await remove({ credentials, key: run.remoteKey });
      await BackupRun.updateOne(
        { _id: run._id },
        { $set: { remoteKey: null, prunedAt: new Date() } },
      );
      removed += 1;
    } catch (error) {
      logger.warn(
        { err: error, runId: String(run._id), key: run.remoteKey },
        "Could not delete an expired backup — leaving it for the next sweep",
      );
    }
  }
  return removed;
}

/**
 * Build, upload and record one backup.
 *
 * Failures are recorded and re-thrown: the BackupRun row is what the UI shows,
 * and BullMQ needs the throw to retry. A backup system whose failures are
 * silent is worse than no backup system, because it is believed.
 *
 * @param {string} destinationId
 * @param {{trigger?: "schedule"|"manual"}} [options]
 * @returns {Promise<object>} the run DTO
 */
export async function runBackup(destinationId, { trigger = "schedule" } = {}) {
  const destination = await BackupDestination.findById(destinationId)
    .select("+credentials")
    .lean();
  if (!destination) throw new Error("Backup destination not found");
  if (!destination.enabled) {
    throw new Error(`Backup destination "${destination.name}" is disabled`);
  }

  const startedAt = new Date();
  const context = { name: destination.name, host: config.appBaseUrl };
  const folderPath = renderFolderPath(
    destination.pathTemplate,
    startedAt,
    context,
  );
  const fileName = renderFileName(destination.nameTemplate, startedAt, context);

  const run = await BackupRun.create({
    destinationId: destination._id,
    destinationName: destination.name,
    provider: destination.provider,
    trigger,
    status: "running",
    startedAt,
  });
  await BackupDestination.updateOne(
    { _id: destination._id },
    { $set: { lastStatus: "running", lastRunAt: startedAt } },
  );

  let archive = null;
  try {
    const credentials = credentialsOf(destination);
    archive = await buildBackupArchive({
      contents: destination.contents ?? {},
      fileName,
    });

    const { key, location } = await providerFor(destination.provider).upload({
      credentials,
      folderPath,
      fileName,
      filePath: archive.filePath,
      sizeBytes: archive.sizeBytes,
      checksum: archive.checksum,
    });

    const prunedCount = await pruneOldBackups(destination, credentials);
    const finishedAt = new Date();

    await BackupRun.updateOne(
      { _id: run._id },
      {
        $set: {
          status: "success",
          finishedAt,
          durationMs: finishedAt - startedAt,
          sizeBytes: archive.sizeBytes,
          checksum: archive.checksum,
          collectionCount: archive.collectionCount,
          documentCount: archive.documentCount,
          fileCount: archive.fileCount,
          remoteKey: key,
          location,
          prunedCount,
        },
      },
    );
    await BackupDestination.updateOne(
      { _id: destination._id },
      {
        $set: {
          lastStatus: "success",
          lastRunAt: finishedAt,
          lastSizeBytes: archive.sizeBytes,
          lastLocation: location,
          lastError: null,
        },
      },
    );

    await writeAudit({
      user: trigger === "manual" ? "admin" : "system",
      action: "backup.run",
      category: "system",
      result: "success",
      details: {
        destinationId: String(destination._id),
        provider: destination.provider,
        sizeBytes: archive.sizeBytes,
        location,
        prunedCount,
      },
    });

    logger.info(
      {
        destinationId: String(destination._id),
        sizeBytes: archive.sizeBytes,
        location,
      },
      "Backup completed",
    );
  } catch (error) {
    const finishedAt = new Date();
    await BackupRun.updateOne(
      { _id: run._id },
      {
        $set: {
          status: "failed",
          finishedAt,
          durationMs: finishedAt - startedAt,
          error: error.message,
        },
      },
    );
    await BackupDestination.updateOne(
      { _id: destination._id },
      {
        $set: {
          lastStatus: "failed",
          lastRunAt: finishedAt,
          lastError: error.message,
        },
      },
    );
    await writeAudit({
      user: trigger === "manual" ? "admin" : "system",
      action: "backup.run",
      category: "system",
      result: "failure",
      details: {
        destinationId: String(destination._id),
        provider: destination.provider,
        error: error.message,
      },
    });
    logger.error(
      { err: error, destinationId: String(destination._id) },
      "Backup failed",
    );
    throw error;
  } finally {
    await archive?.cleanup();
  }

  const updated = await BackupRun.findById(run._id).lean();
  return toBackupRunDtoList([updated])[0];
}

/**
 * Re-arm every stored schedule.
 *
 * Job schedulers live in Redis. A Redis that was flushed, moved or restarted
 * without persistence loses them silently — and a backup that stops firing is
 * exactly the failure nobody notices. Running this on worker start-up makes
 * MongoDB the source of truth and Redis a cache of it.
 *
 * @returns {Promise<number>} how many schedules were armed
 */
export async function resyncAllSchedules() {
  const destinations = await BackupDestination.find({}).lean();
  let armed = 0;
  for (const destination of destinations) {
    try {
      await syncBackupSchedule(destination);
      if (destination.enabled && destination.schedule?.enabled) armed += 1;
    } catch (error) {
      logger.error(
        { err: error, destinationId: String(destination._id) },
        "Could not restore a backup schedule",
      );
    }
  }
  if (destinations.length) {
    logger.info(
      { armed, total: destinations.length },
      "Backup schedules synced",
    );
  }
  return armed;
}

export default {
  listDestinations,
  getDestination,
  createDestination,
  updateDestination,
  deleteDestination,
  testDestination,
  listRuns,
  runBackup,
  resyncAllSchedules,
};
