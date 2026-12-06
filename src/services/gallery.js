/**
 * Media gallery.
 *
 * Uploads made while composing are transient: the queue deletes them once the
 * message is delivered. The gallery is the opposite — files the user chose to
 * keep and reuse. It lives in its own directory so no send-path cleanup can
 * reach it, and it is bounded by a quota the user sets in Settings.
 *
 * Sending a gallery item **copies** the file back into `uploads/` rather than
 * handing the queue the original path. That keeps the existing "delete the
 * media after sending" behaviour correct without threading a "but not this
 * one" flag through the queue, the campaign batch and the worker.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { v4 as uuidv4 } from "uuid";
import {
  GALLERY_PROJECTION,
  toGalleryItemDto,
  toGalleryItemDtoList,
  toGalleryUsageDto,
} from "../dto/index.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { GalleryItem } from "../models/GalleryItem.js";
import { getSettings } from "../models/Settings.js";

const logger = createLogger("gallery");

const MEDIA_TYPE_BY_PREFIX = [
  ["image/", "image"],
  ["video/", "video"],
  ["audio/", "audio"],
];

/**
 * @param {string} mimeType
 * @returns {"image"|"video"|"audio"|"document"}
 */
export function mediaTypeOf(mimeType) {
  const found = MEDIA_TYPE_BY_PREFIX.find(([prefix]) =>
    String(mimeType || "").startsWith(prefix),
  );
  return found ? found[1] : "document";
}

/**
 * @returns {Promise<string>} the gallery directory, created if missing
 */
async function ensureGalleryDir() {
  await fsp.mkdir(config.galleryDir, { recursive: true, mode: 0o700 });
  return config.galleryDir;
}

/**
 * Resolve a stored name to an absolute path, refusing anything that escapes
 * the gallery directory.
 *
 * @param {string} storedName
 * @returns {string}
 */
export function galleryFilePath(storedName) {
  const resolved = path.resolve(config.galleryDir, storedName);
  const root = path.resolve(config.galleryDir);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error("Invalid gallery path");
  }
  return resolved;
}

/**
 * @param {string} filePath
 * @returns {Promise<string>} SHA-256 of the file contents
 */
async function checksumOf(filePath) {
  const hash = crypto.createHash("sha256");
  const stream = fs.createReadStream(filePath);
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest("hex");
}

/**
 * The effective quota: whatever Settings holds, clamped to the hard ceiling
 * from configuration.
 *
 * @returns {Promise<number>} bytes
 */
export async function getGalleryQuotaBytes() {
  const settings = await getSettings();
  const stored = Number(settings?.maxGalleryBytes);
  const quota =
    Number.isFinite(stored) && stored > 0
      ? stored
      : config.gallery.defaultMaxBytes;
  return Math.min(quota, config.gallery.hardMaxBytes);
}

/**
 * Bytes and item count currently held by the gallery, summed in MongoDB.
 *
 * @returns {Promise<{usedBytes: number, itemCount: number}>}
 */
export async function getGalleryTotals() {
  const [totals] = await GalleryItem.aggregate([
    {
      $group: {
        _id: null,
        usedBytes: { $sum: "$size" },
        itemCount: { $sum: 1 },
      },
    },
  ]);
  return {
    usedBytes: totals?.usedBytes ?? 0,
    itemCount: totals?.itemCount ?? 0,
  };
}

/**
 * @returns {Promise<object>} the usage DTO shown by the gallery and space
 *   manager
 */
export async function getGalleryUsage() {
  const [{ usedBytes, itemCount }, quotaBytes] = await Promise.all([
    getGalleryTotals(),
    getGalleryQuotaBytes(),
  ]);
  return toGalleryUsageDto({ usedBytes, quotaBytes, itemCount });
}

/**
 * Copy an uploaded file into the gallery.
 *
 * Re-uploading identical content returns the existing item rather than storing
 * a second copy, so the quota tracks distinct media rather than upload count.
 *
 * @param {object} params
 * @param {string} params.filePath path of the uploaded temp file
 * @param {string} params.originalName
 * @param {string} params.mimeType
 * @param {string} [params.title]
 * @param {string[]} [params.tags]
 * @param {string} [params.uploadedBy]
 * @returns {Promise<{item: object, deduplicated: boolean}>}
 * @throws when the file would exceed the configured quota
 */
export async function addToGallery({
  filePath,
  originalName,
  mimeType,
  title = "",
  tags = [],
  uploadedBy = "admin",
}) {
  const stats = await fsp.stat(filePath);
  const checksum = await checksumOf(filePath);

  const existing = await GalleryItem.findOne({ checksum }).lean();
  if (existing) {
    logger.debug({ checksum }, "Gallery upload matched an existing item");
    return { item: toGalleryItemDto(existing), deduplicated: true };
  }

  const [{ usedBytes }, quotaBytes] = await Promise.all([
    getGalleryTotals(),
    getGalleryQuotaBytes(),
  ]);
  if (usedBytes + stats.size > quotaBytes) {
    const error = new Error(
      "Gallery is full. Delete some media or raise the gallery limit in Settings.",
    );
    error.code = "GALLERY_QUOTA_EXCEEDED";
    throw error;
  }

  await ensureGalleryDir();
  const storedName = `${uuidv4()}${path.extname(originalName || "")}`;
  const destination = galleryFilePath(storedName);
  // Copy rather than rename: the upload may live on a different device, and
  // the caller still owns cleaning up its temp file.
  await fsp.copyFile(filePath, destination);

  try {
    const doc = await GalleryItem.create({
      storedName,
      originalName: originalName || storedName,
      title: title || originalName || storedName,
      mimeType,
      mediaType: mediaTypeOf(mimeType),
      size: stats.size,
      checksum,
      tags: tags.filter(Boolean),
      uploadedBy,
    });
    logger.info(
      { galleryId: String(doc._id), size: stats.size },
      "Media added to gallery",
    );
    return { item: toGalleryItemDto(doc.toObject()), deduplicated: false };
  } catch (error) {
    // Don't leave an orphan file behind if the document write fails.
    await fsp.rm(destination, { force: true }).catch(() => {});
    throw error;
  }
}

/**
 * A page of the gallery.
 *
 * @param {{search?: string, mediaType?: string, limit?: number, offset?: number}} [options]
 * @returns {Promise<{items: object[], total: number}>}
 */
export async function listGalleryItems({
  search,
  mediaType,
  limit = 60,
  offset = 0,
} = {}) {
  const filter = {};
  if (typeof mediaType === "string" && mediaType && mediaType !== "all") {
    filter.mediaType = mediaType;
  }
  if (typeof search === "string" && search) {
    const term = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { title: { $regex: term, $options: "i" } },
      { originalName: { $regex: term, $options: "i" } },
      { tags: { $regex: term, $options: "i" } },
    ];
  }

  const [docs, total] = await Promise.all([
    GalleryItem.find(filter, GALLERY_PROJECTION)
      .sort({ createdAt: -1 })
      .skip(offset)
      .limit(limit)
      .lean(),
    GalleryItem.countDocuments(filter),
  ]);
  return { items: toGalleryItemDtoList(docs), total };
}

/**
 * @param {string} id
 * @returns {Promise<object|null>} the DTO
 */
export async function getGalleryItem(id) {
  const doc = await GalleryItem.findById(id, GALLERY_PROJECTION).lean();
  return toGalleryItemDto(doc);
}

/**
 * The raw record, including the on-disk name — for streaming and copying.
 *
 * @param {string} id
 * @returns {Promise<object|null>}
 */
export async function getGalleryRecord(id) {
  return GalleryItem.findById(id).lean();
}

/**
 * @param {string} id
 * @param {{title?: string, tags?: string[]}} updates
 * @returns {Promise<object|null>}
 */
export async function updateGalleryItem(id, { title, tags }) {
  const update = {};
  if (title !== undefined) update.title = title;
  if (tags !== undefined) update.tags = (tags || []).filter(Boolean);
  if (Object.keys(update).length === 0) return getGalleryItem(id);
  const doc = await GalleryItem.findByIdAndUpdate(
    id,
    { $set: update },
    { returnDocument: "after", lean: true, projection: GALLERY_PROJECTION },
  );
  return toGalleryItemDto(doc);
}

/**
 * Delete an item and its file.
 *
 * @param {string} id
 * @returns {Promise<boolean>} whether an item was removed
 */
export async function deleteGalleryItem(id) {
  const doc = await GalleryItem.findByIdAndDelete(id).lean();
  if (!doc) return false;
  await fsp
    .rm(galleryFilePath(doc.storedName), { force: true })
    .catch((error) => {
      logger.warn(
        { err: error, storedName: doc.storedName },
        "Gallery record removed but its file could not be deleted",
      );
    });
  logger.info({ galleryId: id }, "Gallery item deleted");
  return true;
}

/**
 * Copy gallery items into `uploads/` so they can be sent.
 *
 * The copies are what the queue receives, so the existing post-send cleanup
 * deletes the copies and leaves the originals in the gallery untouched.
 *
 * @param {string[]} ids
 * @returns {Promise<string[]>} absolute paths of the copies, in the order the
 *   ids were given
 * @throws when an id does not resolve to a stored file
 */
export async function materializeForSend(ids) {
  const copies = await materializeForSendDetailed(ids);
  return copies.map((copy) => copy.path);
}

/**
 * The same copy, plus which gallery item each copy came from.
 *
 * The queue deletes a message's media once it is delivered, so after a send
 * the only surviving copy of a gallery-sourced attachment is the gallery
 * original — which is exactly why the caller wants the id: it is the one case
 * where the details dialog can still show the operator what was sent.
 *
 * @param {string[]} ids
 * @returns {Promise<Array<{path: string, galleryItemId: string}>>}
 */
export async function materializeForSendDetailed(ids) {
  const uniqueIds = [...new Set((ids || []).filter(Boolean))];
  if (uniqueIds.length === 0) return [];

  const docs = await GalleryItem.find({ _id: { $in: uniqueIds } }).lean();
  const byId = new Map(docs.map((doc) => [String(doc._id), doc]));

  await fsp.mkdir(config.uploadsDir, { recursive: true, mode: 0o700 });

  const copies = [];
  try {
    for (const id of uniqueIds) {
      const doc = byId.get(String(id));
      if (!doc) throw new Error(`Gallery item ${id} not found`);
      const source = galleryFilePath(doc.storedName);
      const destination = path.join(
        config.uploadsDir,
        `${uuidv4()}${path.extname(doc.originalName || doc.storedName)}`,
      );
      await fsp.copyFile(source, destination);
      copies.push({ path: destination, galleryItemId: String(id) });
    }
  } catch (error) {
    // Never leave half a batch of copies behind.
    await Promise.all(
      copies.map((copy) => fsp.rm(copy.path, { force: true }).catch(() => {})),
    );
    throw error;
  }

  await GalleryItem.updateMany(
    { _id: { $in: uniqueIds } },
    { $inc: { usageCount: 1 }, $set: { lastUsedAt: new Date() } },
  );

  return copies;
}

export default {
  materializeForSendDetailed,
  addToGallery,
  listGalleryItems,
  getGalleryItem,
  getGalleryRecord,
  updateGalleryItem,
  deleteGalleryItem,
  materializeForSend,
  getGalleryUsage,
  getGalleryQuotaBytes,
  getGalleryTotals,
  galleryFilePath,
  mediaTypeOf,
};
