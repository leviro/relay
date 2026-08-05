/**
 * Builds the archive a backup uploads.
 *
 * Two decisions worth knowing about:
 *
 *  - **The database dump is Extended JSON, not `mongodump`.** `mongodump` is a
 *    separate binary that is not installed in this app's container and would
 *    have to be version-matched to the server. Reading the collections through
 *    the driver we already hold and writing MongoDB Extended JSON keeps the
 *    dump lossless (ObjectIds, Dates and Longs survive a round trip) with no
 *    external dependency, and the result is greppable text rather than BSON.
 *
 *  - **The archive is written to a temp file, not streamed straight out.** Both
 *    upload paths need the exact byte length up front — S3's signature covers
 *    the payload hash, and Drive's resumable upload declares the size — so the
 *    bytes have to exist somewhere before the first request. Disk is the cheap
 *    place for that; the file is deleted in a `finally`.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { EJSON } from "bson";
import mongoose from "mongoose";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import { writeTarGz } from "../lib/tarStream.js";

const logger = createLogger("backup-archive");

/** Collections that are pure cache or transport state, never worth restoring. */
const SKIPPED_COLLECTIONS = new Set([
  // BullMQ's own bookkeeping lives in Redis, but a stale mongo-side index of
  // it can exist; either way it is rebuilt, not restored.
  "system.profile",
  "system.views",
]);

/**
 * Read one collection into newline-delimited Extended JSON.
 *
 * Buffered per collection rather than streamed, because a tar header has to
 * declare an entry's exact size before its bytes. Collections in this app are
 * message queues and contact lists, not event firehoses, so one collection in
 * memory at a time is a fair trade for not needing a two-pass archive.
 *
 * @param {import("mongodb").Collection} collection
 * @returns {Promise<{buffer: Buffer, count: number}>}
 */
async function dumpCollection(collection) {
  const lines = [];
  let count = 0;
  const cursor = collection.find({});
  for await (const doc of cursor) {
    lines.push(EJSON.stringify(doc, { relaxed: false }));
    count += 1;
  }
  return {
    buffer: Buffer.from(lines.length ? `${lines.join("\n")}\n` : "", "utf8"),
    count,
  };
}

/**
 * Every file under `root`, as tar entries rooted at `prefix`.
 *
 * @param {string} root
 * @param {string} prefix
 * @returns {Promise<{path: string, sourcePath: string, size: number, mtime: Date}[]>}
 */
async function collectFiles(root, prefix) {
  const entries = [];

  async function walk(dir, relative) {
    let listing;
    try {
      listing = await fsp.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    for (const item of listing) {
      const absolute = path.join(dir, item.name);
      const rel = relative ? `${relative}/${item.name}` : item.name;
      if (item.isDirectory()) {
        await walk(absolute, rel);
        continue;
      }
      if (!item.isFile()) continue;
      const stats = await fsp.stat(absolute);
      entries.push({
        path: `${prefix}/${rel}`,
        sourcePath: absolute,
        size: stats.size,
        mtime: stats.mtime,
      });
    }
  }

  await walk(root, "");
  return entries;
}

/**
 * Build the backup archive on disk.
 *
 * @param {object} options
 * @param {{database?: boolean, gallery?: boolean, uploads?: boolean}} options.contents
 * @param {string} options.fileName the archive's own name, for logging only
 * @returns {Promise<{
 *   filePath: string,
 *   sizeBytes: number,
 *   checksum: string,
 *   collectionCount: number,
 *   documentCount: number,
 *   fileCount: number,
 *   cleanup: () => Promise<void>
 * }>}
 */
export async function buildBackupArchive({ contents = {}, fileName }) {
  const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), "wa-backup-"));
  const filePath = path.join(workDir, "archive.tar.gz");
  const cleanup = () =>
    fsp.rm(workDir, { recursive: true, force: true }).catch((error) => {
      logger.warn({ err: error, workDir }, "Could not remove backup temp dir");
    });

  try {
    const entries = [];
    let collectionCount = 0;
    let documentCount = 0;

    if (contents.database !== false) {
      const db = mongoose.connection?.db;
      if (!db) throw new Error("MongoDB is not connected");
      const collections = await db.collections();
      for (const collection of collections) {
        if (SKIPPED_COLLECTIONS.has(collection.collectionName)) continue;
        const { buffer, count } = await dumpCollection(collection);
        entries.push({
          path: `database/${collection.collectionName}.ndjson`,
          buffer,
        });
        collectionCount += 1;
        documentCount += count;
      }
    }

    const fileEntries = [];
    if (contents.gallery !== false) {
      fileEntries.push(...(await collectFiles(config.galleryDir, "gallery")));
    }
    if (contents.uploads === true) {
      fileEntries.push(...(await collectFiles(config.uploadsDir, "uploads")));
    }
    entries.push(...fileEntries);

    // A manifest so whoever opens this in two years knows what they have
    // without reverse-engineering the layout.
    entries.unshift({
      path: "manifest.json",
      buffer: Buffer.from(
        `${JSON.stringify(
          {
            application: "wa-scheduler",
            format: "tar.gz",
            databaseFormat: "mongodb-extended-json-ndjson",
            createdAt: new Date().toISOString(),
            fileName,
            contents: {
              database: contents.database !== false,
              gallery: contents.gallery !== false,
              uploads: contents.uploads === true,
            },
            collectionCount,
            documentCount,
            fileCount: fileEntries.length,
          },
          null,
          2,
        )}\n`,
        "utf8",
      ),
    });

    await writeTarGz(entries, fs.createWriteStream(filePath));

    const stats = await fsp.stat(filePath);
    const checksum = await sha256File(filePath);

    logger.info(
      {
        sizeBytes: stats.size,
        collectionCount,
        documentCount,
        fileCount: fileEntries.length,
      },
      "Backup archive built",
    );

    return {
      filePath,
      sizeBytes: stats.size,
      checksum,
      collectionCount,
      documentCount,
      fileCount: fileEntries.length,
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

/**
 * @param {string} filePath
 * @returns {Promise<string>} lowercase hex SHA-256
 */
export function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

export default { buildBackupArchive, sha256File };
