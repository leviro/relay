/**
 * Space manager.
 *
 * Reports what the app is using on disk, area by area, and reclaims the one
 * category that is safe to reclaim automatically: uploaded media that no
 * longer belongs to any queue job, campaign, template or gallery item.
 *
 * Orphans accumulate because uploads are written before the record that owns
 * them exists — a request that fails in between leaves the file behind.
 */

import fsp from "node:fs/promises";
import path from "node:path";
import { toStorageAreaDto } from "../dto/index.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { Campaign } from "../models/Campaign.js";
import { MessageQueue } from "../models/MessageQueue.js";
import { SimpleTemplate } from "../models/SimpleTemplate.js";
import { Template } from "../models/Template.js";
import { getGalleryUsage } from "./gallery.js";

const logger = createLogger("storage");

// An upload younger than this may belong to a request still in flight, so it
// is never treated as an orphan.
const ORPHAN_MIN_AGE_MS = 6 * 60 * 60 * 1000;

/**
 * Recursively total the files under a directory.
 *
 * @param {string} directory
 * @returns {Promise<{bytes: number, fileCount: number}>} zeroes when the
 *   directory does not exist
 */
export async function measureDirectory(directory) {
  let bytes = 0;
  let fileCount = 0;

  let entries;
  try {
    entries = await fsp.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return { bytes: 0, fileCount: 0 };
    throw error;
  }

  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = await measureDirectory(full);
      bytes += nested.bytes;
      fileCount += nested.fileCount;
      continue;
    }
    try {
      const stats = await fsp.stat(full);
      bytes += stats.size;
      fileCount += 1;
    } catch {
      // The file vanished between readdir and stat — nothing to count.
    }
  }

  return { bytes, fileCount };
}

/**
 * Every media path currently referenced by a record.
 *
 * @returns {Promise<Set<string>>} absolute, resolved paths
 */
async function referencedUploadPaths() {
  const [jobs, campaigns, templates, simpleTemplates] = await Promise.all([
    MessageQueue.find(
      {
        $or: [
          { mediaPath: { $ne: null } },
          { "mediaPaths.0": { $exists: true } },
        ],
      },
      { mediaPath: 1, mediaPaths: 1 },
    ).lean(),
    Campaign.find(
      { "mediaPaths.0": { $exists: true } },
      { mediaPaths: 1 },
    ).lean(),
    Template.find({ mediaPath: { $ne: null } }, { mediaPath: 1 }).lean(),
    SimpleTemplate.find({ mediaPath: { $ne: null } }, { mediaPath: 1 }).lean(),
  ]);

  const referenced = new Set();
  const add = (value) => {
    if (value) referenced.add(path.resolve(value));
  };

  for (const job of jobs) {
    add(job.mediaPath);
    for (const media of job.mediaPaths || []) add(media);
  }
  for (const campaign of campaigns) {
    for (const media of campaign.mediaPaths || []) add(media);
  }
  for (const template of templates) add(template.mediaPath);
  for (const template of simpleTemplates) add(template.mediaPath);

  return referenced;
}

/**
 * Uploaded files no record points at and that are old enough to be safe.
 *
 * @param {{minAgeMs?: number}} [options]
 * @returns {Promise<{files: string[], bytes: number}>}
 */
export async function findOrphanUploads({ minAgeMs = ORPHAN_MIN_AGE_MS } = {}) {
  const referenced = await referencedUploadPaths();
  const cutoff = Date.now() - minAgeMs;

  let entries;
  try {
    entries = await fsp.readdir(config.uploadsDir, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return { files: [], bytes: 0 };
    throw error;
  }

  const files = [];
  let bytes = 0;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const full = path.resolve(config.uploadsDir, entry.name);
    if (referenced.has(full)) continue;
    try {
      const stats = await fsp.stat(full);
      if (stats.mtimeMs > cutoff) continue;
      files.push(full);
      bytes += stats.size;
    } catch {
      // Raced with a delete; skip it.
    }
  }

  return { files, bytes };
}

/**
 * Delete the orphaned uploads.
 *
 * @param {{minAgeMs?: number}} [options]
 * @returns {Promise<{deleted: number, bytes: number}>}
 */
export async function cleanupOrphanUploads(options = {}) {
  const { files, bytes } = await findOrphanUploads(options);
  let deleted = 0;
  for (const file of files) {
    try {
      await fsp.rm(file, { force: true });
      deleted += 1;
    } catch (error) {
      logger.warn({ err: error, file }, "Could not delete orphaned upload");
    }
  }
  logger.info({ deleted, bytes }, "Orphaned uploads cleaned up");
  return { deleted, bytes };
}

/**
 * The full space-manager view: one row per area, the gallery quota, and how
 * much is currently reclaimable.
 *
 * @returns {Promise<object>}
 */
export async function getStorageOverview() {
  const [uploads, gallery, logs, data, galleryUsage, orphans] =
    await Promise.all([
      measureDirectory(config.uploadsDir),
      measureDirectory(config.galleryDir),
      measureDirectory(config.logsDir),
      measureDirectory(config.dataDir),
      getGalleryUsage(),
      findOrphanUploads(),
    ]);

  const areas = [
    {
      key: "gallery",
      label: "Media gallery",
      description:
        "Media you have saved for reuse. Bounded by the gallery limit.",
      bytes: gallery.bytes,
      fileCount: gallery.fileCount,
    },
    {
      key: "uploads",
      label: "Pending uploads",
      description:
        "Media attached to queued or scheduled messages. Deleted automatically once the message is sent.",
      bytes: uploads.bytes,
      fileCount: uploads.fileCount,
      reclaimable: orphans.files.length > 0,
    },
    {
      key: "logs",
      label: "Logs",
      description: "Rotated application logs.",
      bytes: logs.bytes,
      fileCount: logs.fileCount,
    },
    {
      key: "data",
      label: "Application data",
      description: "Session state and other runtime files.",
      bytes: data.bytes,
      fileCount: data.fileCount,
    },
  ];

  const totalBytes = areas.reduce((sum, area) => sum + area.bytes, 0);

  return {
    areas: areas.map(toStorageAreaDto),
    totalBytes,
    gallery: galleryUsage,
    reclaimable: {
      orphanUploads: orphans.files.length,
      bytes: orphans.bytes,
    },
  };
}

export default {
  getStorageOverview,
  findOrphanUploads,
  cleanupOrphanUploads,
  measureDirectory,
};
