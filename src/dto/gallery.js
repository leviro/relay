/**
 * Gallery and storage DTOs.
 *
 * `storedName` and `checksum` stay server-side: the first is a filesystem
 * path component and the second lets a caller probe for the existence of a
 * file by content. Clients address an item by id and load it through
 * `/api/media/gallery/:id/file`.
 */

import { idOf, iso, mapList, num, projection } from "./common.js";

export const GALLERY_FIELDS = [
  "originalName",
  "title",
  "mimeType",
  "mediaType",
  "size",
  "tags",
  "usageCount",
  "lastUsedAt",
  "uploadedBy",
  "createdAt",
  "updatedAt",
];

export const GALLERY_PROJECTION = projection(GALLERY_FIELDS);

/**
 * @param {number} bytes
 * @returns {string} e.g. "1.4 MB"
 */
export function formatBytes(bytes) {
  const value = num(bytes);
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let scaled = value / 1024;
  let unit = 0;
  while (scaled >= 1024 && unit < units.length - 1) {
    scaled /= 1024;
    unit += 1;
  }
  return `${scaled.toFixed(scaled >= 10 ? 0 : 1)} ${units[unit]}`;
}

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toGalleryItemDto(doc) {
  if (!doc) return null;
  const id = idOf(doc);
  return {
    id,
    originalName: doc.originalName ?? "",
    title: doc.title || doc.originalName || "",
    mimeType: doc.mimeType ?? "application/octet-stream",
    mediaType: doc.mediaType ?? "document",
    size: num(doc.size),
    sizeLabel: formatBytes(doc.size),
    tags: doc.tags ?? [],
    usageCount: num(doc.usageCount),
    lastUsedAt: iso(doc.lastUsedAt),
    uploadedBy: doc.uploadedBy ?? null,
    // Streamed by the media router, which sits ahead of the SPA-only header
    // gate so <img>/<video> can load it directly.
    url: id ? `/api/media/gallery/${id}/file` : null,
    thumbnailUrl:
      id && doc.mediaType === "image" ? `/api/media/gallery/${id}/file` : null,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const toGalleryItemDtoList = (docs) => mapList(docs, toGalleryItemDto);

/**
 * Quota state for the gallery.
 *
 * @param {{usedBytes: number, quotaBytes: number, itemCount: number}} usage
 * @returns {object}
 */
export function toGalleryUsageDto({ usedBytes, quotaBytes, itemCount }) {
  const used = num(usedBytes);
  const quota = num(quotaBytes);
  const remaining = Math.max(quota - used, 0);
  return {
    usedBytes: used,
    usedLabel: formatBytes(used),
    quotaBytes: quota,
    quotaLabel: formatBytes(quota),
    remainingBytes: remaining,
    remainingLabel: formatBytes(remaining),
    percentUsed:
      quota > 0 ? Math.min(Math.round((used / quota) * 100), 100) : 0,
    itemCount: num(itemCount),
    isFull: quota > 0 && used >= quota,
  };
}

/**
 * One row of the space manager.
 *
 * @param {{key: string, label: string, description?: string, bytes: number,
 *   fileCount: number, reclaimable?: boolean}} area
 * @returns {object}
 */
export function toStorageAreaDto(area) {
  return {
    key: area.key,
    label: area.label,
    description: area.description ?? "",
    bytes: num(area.bytes),
    sizeLabel: formatBytes(area.bytes),
    fileCount: num(area.fileCount),
    reclaimable: Boolean(area.reclaimable),
  };
}

export default {
  toGalleryItemDto,
  toGalleryItemDtoList,
  toGalleryUsageDto,
  toStorageAreaDto,
  formatBytes,
  GALLERY_FIELDS,
  GALLERY_PROJECTION,
};
