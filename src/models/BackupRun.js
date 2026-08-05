/**
 * BackupRun Model
 *
 * One row per backup attempt, successful or not.
 *
 * A backup system whose failures are invisible is worse than none at all: the
 * operator believes they are covered right up until they need the copy that
 * was never written. So every run is recorded — including the ones that threw
 * — and the list is what the UI shows, not just "last status" on the
 * destination.
 *
 * `remoteKey` is kept so retention can delete exactly the objects this app
 * wrote, rather than listing the destination and guessing which files are ours.
 */

import mongoose from "mongoose";

const { Schema, model, Types } = mongoose;

const BackupRunSchema = new Schema(
  {
    destinationId: {
      type: Types.ObjectId,
      ref: "BackupDestination",
      required: true,
      // No `index: true` here: the compound index below starts with this
      // field, and a compound index already serves every prefix of itself.
      // Declaring both builds two indexes — double the write cost and double
      // the RAM — for one query pattern.
    },
    destinationName: { type: String },
    provider: { type: String },

    trigger: {
      type: String,
      enum: ["schedule", "manual"],
      default: "schedule",
    },
    status: {
      type: String,
      enum: ["running", "success", "failed"],
      default: "running",
    },

    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date },
    durationMs: { type: Number },

    sizeBytes: { type: Number },
    // What actually went in, so a restore knows what it is looking at.
    collectionCount: { type: Number },
    documentCount: { type: Number },
    fileCount: { type: Number },

    // Where it landed. `remoteKey` is the provider's own identifier — an S3
    // object key, or a Drive file id.
    remoteKey: { type: String },
    location: { type: String },
    checksum: { type: String },

    error: { type: String },
    // How many *older* copies this run's retention sweep deleted.
    prunedCount: { type: Number, default: 0 },
    // Set on a row whose own uploaded copy has since been deleted by a later
    // run's retention sweep. Separate from `prunedCount` so "I deleted three
    // old copies" and "my copy is gone" cannot be read off the same number.
    prunedAt: { type: Date },
  },
  { timestamps: true },
);

BackupRunSchema.index({ destinationId: 1, startedAt: -1 });
// History is useful for a while and then it is noise; a year is plenty to spot
// a backup that has been quietly failing.
BackupRunSchema.index(
  { startedAt: 1 },
  { expireAfterSeconds: 60 * 60 * 24 * 365 },
);

export const BackupRun = model("BackupRun", BackupRunSchema);
