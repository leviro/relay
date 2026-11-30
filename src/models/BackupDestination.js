/**
 * BackupDestination Model
 *
 * Where backups go, what goes into them, and how often. One document per
 * configured target, so several can run on different schedules — a nightly
 * database-only copy to R2 and a weekly full copy to Drive, say.
 *
 * `credentials` holds provider secrets as AES-256-GCM ciphertext (see
 * src/lib/secretCrypto.js). It is `select: false`, so a query has to ask for
 * it explicitly: the DTO cannot leak what it never loaded, and only the code
 * that actually uploads reaches for it.
 */

import mongoose from "mongoose";

const { Schema, model } = mongoose;

/** What a backup archive may contain. */
const ContentsSchema = new Schema(
  {
    // Every MongoDB collection, as newline-delimited Extended JSON.
    database: { type: Boolean, default: true },
    // gallery/ — media the user chose to keep. Not reconstructible.
    gallery: { type: Boolean, default: true },
    // uploads/ — scratch space the send path deletes on delivery. Off by
    // default: it is transient by design, so backing it up mostly captures
    // files that are about to be removed anyway.
    uploads: { type: Boolean, default: false },
  },
  { _id: false },
);

const ScheduleSchema = new Schema(
  {
    enabled: { type: Boolean, default: false },
    // A 5-field cron expression. BullMQ owns the actual timer (a job
    // scheduler keyed on this destination's id), so nothing here has to
    // survive a restart on its own.
    cron: { type: String, default: "0 3 * * *" },
    // IANA zone the cron is evaluated in. "3am" means 3am where the operator
    // lives, not 3am UTC.
    timezone: { type: String, default: "UTC" },
  },
  { _id: false },
);

const BackupDestinationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    provider: {
      type: String,
      enum: ["gdrive", "s3", "r2"],
      required: true,
    },
    enabled: { type: Boolean, default: true },

    // Where inside the destination the archive lands, and what it is called.
    // Both are `{{token}}` templates (src/lib/pathTemplate.js) — a fixed name
    // would make every run overwrite the last one, which is the single failure
    // mode a backup must not have.
    pathTemplate: { type: String, default: "leviro-relay/{{YYYY}}/{{MM}}" },
    nameTemplate: { type: String, default: "backup-{{datetime}}.tar.gz" },

    contents: { type: ContentsSchema, default: () => ({}) },
    schedule: { type: ScheduleSchema, default: () => ({}) },

    // Copies older than this are deleted after a successful run. 0 keeps
    // everything — pruning is opt-in, because deleting backups automatically
    // is the kind of thing that should be asked for, not assumed.
    retentionDays: { type: Number, default: 30, min: 0 },

    // Provider secrets, encrypted per value. Shapes differ by provider:
    //   s3/r2   → accessKeyId, secretAccessKey, region, bucket, endpoint,
    //             allowPrivateEndpoint ("true" opts a private/loopback
    //             endpoint such as self-hosted MinIO in; see s3Client.js)
    //   gdrive  → clientId, clientSecret, refreshToken, folderId
    credentials: {
      type: Map,
      of: String,
      default: () => new Map(),
      select: false,
    },
    // Readable, non-secret preview of the credentials, so the UI can say
    // "which key is configured" without the key ever leaving the server.
    credentialHints: { type: Map, of: String, default: () => new Map() },

    lastRunAt: { type: Date },
    lastStatus: {
      type: String,
      enum: ["never", "success", "failed", "running"],
      default: "never",
    },
    lastError: { type: String },
    lastSizeBytes: { type: Number },
    lastLocation: { type: String },
    nextRunAt: { type: Date },

    createdBy: { type: String, default: "admin" },
  },
  { timestamps: true },
);

BackupDestinationSchema.index({ enabled: 1, "schedule.enabled": 1 });

export const BackupDestination = model(
  "BackupDestination",
  BackupDestinationSchema,
);
