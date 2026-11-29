/**
 * Backup DTOs.
 *
 * The one rule that matters here: **`credentials` is never mapped.** The
 * schema marks it `select: false` so an ordinary query does not even load it,
 * and this mapper does not name it, so adding a field to the credential map
 * later cannot make it reachable over HTTP. What the client gets instead is
 * `credentialHints` — the non-secret values in full (bucket, region, endpoint)
 * and the secrets as a four-and-four preview that is useless to anyone who
 * doesn't already have them.
 */

import { idOf, iso, mapList, num } from "./common.js";

/**
 * The credential fields each provider accepts. Exported because the service
 * filters incoming payloads against it — a Drive destination must not be able
 * to carry an S3 secret — and the UI renders its form from the same list, so
 * the two cannot drift.
 *
 * `allowPrivateEndpoint` is not a secret: it is the operator's explicit
 * opt-in to a private/loopback S3-compatible endpoint (self-hosted MinIO on
 * `localhost` or RFC 1918 space). It is stored with the credentials, so it is
 * encrypted at rest like them and shown back in full by `credentialHints`,
 * and the S3 client refuses a private endpoint without it — see
 * src/services/storage/s3Client.js.
 */
export const BACKUP_CREDENTIAL_FIELDS = {
  s3: [
    "accessKeyId",
    "secretAccessKey",
    "bucket",
    "region",
    "endpoint",
    "allowPrivateEndpoint",
  ],
  r2: [
    "accessKeyId",
    "secretAccessKey",
    "bucket",
    "region",
    "endpoint",
    "allowPrivateEndpoint",
  ],
  gdrive: ["clientId", "clientSecret", "refreshToken", "folderId"],
};

/**
 * @param {unknown} value a Mongoose Map, a plain object, or nothing
 * @returns {Record<string, string>}
 */
function mapToObject(value) {
  if (!value) return {};
  if (value instanceof Map) return Object.fromEntries(value);
  return { ...value };
}

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toBackupDestinationDto(doc) {
  if (!doc) return null;
  const hints = mapToObject(doc.credentialHints);
  return {
    id: idOf(doc),
    name: doc.name ?? "",
    provider: doc.provider ?? "s3",
    enabled: doc.enabled !== false,
    pathTemplate: doc.pathTemplate ?? "",
    nameTemplate: doc.nameTemplate ?? "",
    contents: {
      database: doc.contents?.database !== false,
      gallery: doc.contents?.gallery !== false,
      uploads: doc.contents?.uploads === true,
    },
    schedule: {
      enabled: Boolean(doc.schedule?.enabled),
      cron: doc.schedule?.cron ?? "0 3 * * *",
      timezone: doc.schedule?.timezone ?? "UTC",
    },
    retentionDays: num(doc.retentionDays, 30),
    // Deliberately not `credentials` — see the module comment.
    credentialHints: hints,
    configured: Object.keys(hints).length > 0,
    lastRunAt: iso(doc.lastRunAt),
    lastStatus: doc.lastStatus ?? "never",
    lastError: doc.lastError ?? null,
    lastSizeBytes: doc.lastSizeBytes ?? null,
    lastLocation: doc.lastLocation ?? null,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toBackupRunDto(doc) {
  if (!doc) return null;
  return {
    id: idOf(doc),
    destinationId: doc.destinationId ? String(doc.destinationId) : null,
    destinationName: doc.destinationName ?? null,
    provider: doc.provider ?? null,
    trigger: doc.trigger ?? "schedule",
    status: doc.status ?? "running",
    startedAt: iso(doc.startedAt),
    finishedAt: iso(doc.finishedAt),
    durationMs: doc.durationMs ?? null,
    sizeBytes: doc.sizeBytes ?? null,
    collectionCount: doc.collectionCount ?? null,
    documentCount: doc.documentCount ?? null,
    fileCount: doc.fileCount ?? null,
    location: doc.location ?? null,
    checksum: doc.checksum ?? null,
    // How many older copies this run's retention sweep removed.
    prunedCount: num(doc.prunedCount),
    // Whether this run's own copy has since been deleted by a later sweep.
    pruned: Boolean(doc.prunedAt),
    // The provider's own key is an internal handle used for retention; it is
    // not something the client needs, and for Drive it is a directly
    // addressable file id.
    error: doc.error ?? null,
  };
}

export const toBackupDestinationDtoList = (docs) =>
  mapList(docs, toBackupDestinationDto);

export const toBackupRunDtoList = (docs) => mapList(docs, toBackupRunDto);

export default {
  BACKUP_CREDENTIAL_FIELDS,
  toBackupDestinationDto,
  toBackupDestinationDtoList,
  toBackupRunDto,
  toBackupRunDtoList,
};
