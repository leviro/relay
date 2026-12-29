/**
 * Gallery and space-manager HTTP handlers.
 */

import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { config } from "../lib/config.js";
import { cleanupFiles } from "../lib/fileCleanup.js";
import { createLogger } from "../lib/logger.js";
import {
  sendError,
  sendSuccess,
  sendValidationError,
} from "../lib/responseHelpers.js";
import { mimeTypeFilter } from "../lib/uploadErrors.js";
import { writeAudit } from "../models/AuditLog.js";
import { getSettings, updateSettings } from "../models/Settings.js";
import {
  addToGallery,
  deleteGalleryItem,
  getGalleryItem,
  getGalleryUsage,
  listGalleryItems,
  updateGalleryItem,
} from "../services/gallery.js";
import {
  cleanupOrphanUploads,
  getStorageOverview,
} from "../services/storage.js";

const logger = createLogger("gallery-controller");

// Uploads land in the normal uploads directory first and are copied into the
// gallery only once accepted, so a rejected upload never occupies gallery quota.
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(config.uploadsDir)) {
      fs.mkdirSync(config.uploadsDir, { recursive: true, mode: 0o700 });
    }
    cb(null, config.uploadsDir);
  },
  filename: (_req, file, cb) =>
    cb(null, `${uuidv4()}${path.extname(file.originalname)}`),
});

export const uploadGalleryMedia = multer({
  storage,
  limits: { fileSize: config.upload.maxFileSize },
  // Rejections are turned into a 400 that names the type by the
  // `handleUploadErrors` wrapper at the route; unwrapped, multer's `next(err)`
  // reaches the generic handler and the operator sees a bare 500.
  fileFilter: mimeTypeFilter(),
});

function actorOf(req) {
  return req.user?.username || "admin";
}

/**
 * GET /api/gallery — one page of the gallery plus quota usage
 */
export async function listGallery(req, res) {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 60, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const [{ items, total }, usage] = await Promise.all([
      listGalleryItems({
        search: req.query.search,
        mediaType: req.query.mediaType,
        limit,
        offset,
      }),
      getGalleryUsage(),
    ]);
    return sendSuccess(res, { items, total, limit, offset, usage });
  } catch (err) {
    logger.error({ err }, "listGallery error");
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/gallery — add one or more files to the gallery
 *
 * Partial success is reported rather than swallowed: when a batch pushes past
 * the quota, the files that fitted are kept and the rest are listed as errors.
 */
export async function uploadToGallery(req, res) {
  const files = Array.isArray(req.files) ? req.files : [];
  const uploaded = files.map((file) => file.path);
  try {
    if (uploaded.length === 0) {
      return sendValidationError(res, ["No files uploaded"]);
    }

    const tags = String(req.body.tags || "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);

    const items = [];
    const errors = [];
    for (const file of files) {
      try {
        const { item, deduplicated } = await addToGallery({
          filePath: file.path,
          originalName: file.originalname,
          mimeType: file.mimetype,
          title:
            files.length === 1 && typeof req.body.title === "string"
              ? req.body.title
              : "",
          tags,
          uploadedBy: actorOf(req),
        });
        items.push({ ...item, deduplicated });
      } catch (error) {
        errors.push({ file: file.originalname, error: error.message });
      }
    }

    await writeAudit({
      user: actorOf(req),
      action: "gallery.upload",
      category: "settings",
      result: errors.length > 0 ? "warning" : "success",
      details: { added: items.length, failed: errors.length },
    });

    const usage = await getGalleryUsage();
    if (items.length === 0) {
      return sendError(res, errors[0]?.error || "Upload failed", 400);
    }
    return sendSuccess(
      res,
      { items, errors, usage },
      errors.length > 0
        ? `Added ${items.length} file(s); ${errors.length} could not be saved`
        : `Added ${items.length} file(s) to the gallery`,
    );
  } catch (err) {
    logger.error({ err }, "uploadToGallery error");
    return sendError(res, err.message, 500);
  } finally {
    // The gallery keeps its own copies; the temp uploads are always removed.
    cleanupFiles(uploaded);
  }
}

/**
 * GET /api/gallery/:id
 */
export async function getGallery(req, res) {
  try {
    const item = await getGalleryItem(req.params.id);
    if (!item) return sendError(res, "Gallery item not found", 404);
    return sendSuccess(res, { item });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * PATCH /api/gallery/:id — rename or retag
 */
export async function patchGallery(req, res) {
  try {
    const item = await updateGalleryItem(req.params.id, {
      title: req.body.title,
      tags: Array.isArray(req.body.tags)
        ? req.body.tags
        : req.body.tags === undefined
          ? undefined
          : String(req.body.tags)
              .split(",")
              .map((tag) => tag.trim()),
    });
    if (!item) return sendError(res, "Gallery item not found", 404);
    return sendSuccess(res, { item }, "Gallery item updated");
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * DELETE /api/gallery/:id
 */
export async function removeGallery(req, res) {
  try {
    const removed = await deleteGalleryItem(req.params.id);
    if (!removed) return sendError(res, "Gallery item not found", 404);
    await writeAudit({
      user: actorOf(req),
      action: "gallery.delete",
      category: "settings",
      details: { galleryId: req.params.id },
    });
    const usage = await getGalleryUsage();
    return sendSuccess(res, { usage }, "Gallery item deleted");
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}

/**
 * GET /api/gallery/storage — the space manager view
 */
export async function showStorage(_req, res) {
  try {
    const overview = await getStorageOverview();
    return sendSuccess(res, overview);
  } catch (err) {
    logger.error({ err }, "showStorage error");
    return sendError(res, err.message, 500);
  }
}

/**
 * POST /api/gallery/storage/cleanup — reclaim orphaned uploads
 */
export async function runStorageCleanup(req, res) {
  try {
    const { deleted, bytes } = await cleanupOrphanUploads();
    await writeAudit({
      user: actorOf(req),
      action: "storage.cleanup",
      category: "settings",
      details: { deleted, bytes },
    });
    const overview = await getStorageOverview();
    return sendSuccess(
      res,
      { deleted, bytes, overview },
      deleted === 0
        ? "Nothing to reclaim — no orphaned uploads found"
        : `Reclaimed ${deleted} orphaned file(s)`,
    );
  } catch (err) {
    logger.error({ err }, "runStorageCleanup error");
    return sendError(res, err.message, 500);
  }
}

/**
 * PUT /api/gallery/storage/limit — set the gallery quota
 */
export async function setGalleryLimit(req, res) {
  try {
    const megabytes = Number(req.body.maxGalleryMb);
    if (!Number.isFinite(megabytes) || megabytes <= 0) {
      return sendValidationError(res, [
        "Gallery limit must be a positive number of megabytes",
      ]);
    }

    const requested = Math.round(megabytes * 1024 * 1024);
    const hardMax = config.gallery.hardMaxBytes;
    if (requested > hardMax) {
      return sendValidationError(res, [
        `Gallery limit cannot exceed ${Math.floor(hardMax / (1024 * 1024))} MB`,
      ]);
    }

    // Shrinking below current usage is allowed — it blocks new uploads rather
    // than deleting anything the user already saved.
    const usage = await getGalleryUsage();
    await updateSettings({ maxGalleryBytes: requested });
    await writeAudit({
      user: actorOf(req),
      action: "settings.galleryLimit",
      category: "settings",
      details: { maxGalleryBytes: requested, usedBytes: usage.usedBytes },
    });

    return sendSuccess(
      res,
      { usage: await getGalleryUsage() },
      requested < usage.usedBytes
        ? "Gallery limit saved. It is below current usage, so new uploads are blocked until you free space."
        : "Gallery limit saved",
    );
  } catch (err) {
    logger.error({ err }, "setGalleryLimit error");
    return sendError(res, err.message, 500);
  }
}

/**
 * GET /api/gallery/storage/limit — current quota and the ceiling it may be
 * raised to
 */
export async function getGalleryLimit(_req, res) {
  try {
    const [settings, usage] = await Promise.all([
      getSettings(),
      getGalleryUsage(),
    ]);
    return sendSuccess(res, {
      usage,
      maxGalleryBytes: settings?.maxGalleryBytes ?? null,
      defaultMaxBytes: config.gallery.defaultMaxBytes,
      hardMaxBytes: config.gallery.hardMaxBytes,
    });
  } catch (err) {
    return sendError(res, err.message, 500);
  }
}
