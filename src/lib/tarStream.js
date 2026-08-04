/**
 * Minimal streaming tar writer.
 *
 * A backup has to arrive as one file — an object store PUT is one object, and
 * a Drive upload is one file — so the database dump and the gallery have to be
 * packed together. Node ships gzip but no archiver, and `.tar.gz` is the one
 * container every operating system and every restore tool already opens, so
 * the ~100 lines of ustar header framing here buy back a dependency that would
 * otherwise sit in the trust path of the app's own backups.
 *
 * The format written is POSIX ustar: a 512-byte header per entry, contents
 * padded to a 512-byte boundary, and two zero blocks to end the archive.
 * Streaming matters — a gallery can be gigabytes, and none of it is buffered.
 */

import { createReadStream } from "node:fs";
import { PassThrough } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";

const BLOCK_SIZE = 512;
/** ustar splits a >100-char path across `prefix` (155) and `name` (100). */
const MAX_NAME = 100;
const MAX_PREFIX = 155;

/**
 * @param {number} value
 * @param {number} length including the trailing NUL
 * @returns {string} zero-padded octal, ustar style
 */
function octal(value, length) {
  return `${value.toString(8).padStart(length - 1, "0")}\0`;
}

/**
 * ustar stores paths in two fields. Anything that cannot be split to fit is
 * rejected rather than silently truncated — a backup with a mangled path
 * inside it is worse than a backup that failed loudly.
 *
 * @param {string} path
 * @returns {{name: string, prefix: string}}
 */
function splitPath(path) {
  if (Buffer.byteLength(path) <= MAX_NAME) return { name: path, prefix: "" };

  // Split on the last separator that leaves both halves within their limits.
  const parts = path.split("/");
  for (let index = parts.length - 1; index > 0; index -= 1) {
    const name = parts.slice(index).join("/");
    const prefix = parts.slice(0, index).join("/");
    if (
      Buffer.byteLength(name) <= MAX_NAME &&
      Buffer.byteLength(prefix) <= MAX_PREFIX
    ) {
      return { name, prefix };
    }
  }
  throw new Error(`Path too long for a tar entry: ${path}`);
}

/**
 * @param {object} entry
 * @param {string} entry.path
 * @param {number} entry.size
 * @param {number} entry.mode
 * @param {Date} entry.mtime
 * @returns {Buffer} one 512-byte header block
 */
function header({ path, size, mode, mtime }) {
  const { name, prefix } = splitPath(path);
  const block = Buffer.alloc(BLOCK_SIZE);

  block.write(name, 0, 100, "utf8");
  block.write(octal(mode & 0o7777, 8), 100, 8, "utf8");
  block.write(octal(0, 8), 108, 8, "utf8"); // uid
  block.write(octal(0, 8), 116, 8, "utf8"); // gid
  block.write(octal(size, 12), 124, 12, "utf8");
  block.write(octal(Math.floor(mtime.getTime() / 1000), 12), 136, 12, "utf8");
  // The checksum field is treated as spaces while the checksum is computed.
  block.write("        ", 148, 8, "utf8");
  block.write("0", 156, 1, "utf8"); // typeflag: regular file
  block.write("ustar\0", 257, 6, "utf8");
  block.write("00", 263, 2, "utf8");
  block.write(prefix, 345, 155, "utf8");

  let checksum = 0;
  for (const byte of block) checksum += byte;
  // Trailing NUL + space is what GNU tar writes and every reader accepts.
  block.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "utf8");

  return block;
}

/**
 * @param {number} size
 * @returns {number} bytes of zero padding needed after a body of `size`
 */
function padding(size) {
  const remainder = size % BLOCK_SIZE;
  return remainder === 0 ? 0 : BLOCK_SIZE - remainder;
}

/**
 * Build a gzipped tar from a list of entries and write it to `destination`.
 *
 * Each entry is either an in-memory `Buffer` (the database dump) or a path on
 * disk to stream (a gallery file). Entries are written in order, and the
 * archive is finished with the two zero blocks the format requires.
 *
 * @param {{path: string, buffer?: Buffer, sourcePath?: string, size?: number, mode?: number, mtime?: Date}[]} entries
 * @param {import("node:stream").Writable} destination
 * @returns {Promise<void>}
 */
export async function writeTarGz(entries, destination) {
  const tar = new PassThrough();
  // The gzip and the destination write are started first, so back-pressure
  // from a slow upload reaches the file reads instead of buffering in memory.
  const finished = pipeline(tar, createGzip(), destination);

  try {
    for (const entry of entries) {
      const size = entry.buffer ? entry.buffer.length : (entry.size ?? 0);
      const block = header({
        path: entry.path,
        size,
        mode: entry.mode ?? 0o644,
        mtime: entry.mtime ?? new Date(),
      });

      if (!tar.write(block)) await once(tar, "drain");

      if (entry.buffer) {
        if (!tar.write(entry.buffer)) await once(tar, "drain");
      } else if (entry.sourcePath) {
        await streamInto(tar, createReadStream(entry.sourcePath));
      }

      const pad = padding(size);
      if (pad > 0 && !tar.write(Buffer.alloc(pad))) await once(tar, "drain");
    }

    // Two zero blocks mark end-of-archive.
    tar.end(Buffer.alloc(BLOCK_SIZE * 2));
  } catch (error) {
    tar.destroy(error);
    // Destroying the source rejects the pipeline too. It has to be awaited
    // (and swallowed) here, or that rejection surfaces as an unhandled one
    // after this function has already thrown the real cause.
    await finished.catch(() => {});
    throw error;
  }

  await finished;
}

/**
 * Pipe a source into the tar stream without ending it — `pipeline` would close
 * the destination after the first entry.
 *
 * @param {import("node:stream").Writable} target
 * @param {import("node:stream").Readable} source
 * @returns {Promise<void>}
 */
function streamInto(target, source) {
  return new Promise((resolve, reject) => {
    source.on("error", reject);
    source.on("end", resolve);
    source.pipe(target, { end: false });
  });
}

/**
 * @param {import("node:stream").EventEmitter} emitter
 * @param {string} event
 * @returns {Promise<void>}
 */
function once(emitter, event) {
  return new Promise((resolve) => emitter.once(event, resolve));
}

/**
 * Convenience wrapper returning the archive as a readable stream instead of
 * writing it somewhere — used by the upload paths, which want to hand a stream
 * straight to an HTTP request body.
 *
 * @param {Parameters<typeof writeTarGz>[0]} entries
 * @returns {import("node:stream").Readable}
 */
export function tarGzStream(entries) {
  const output = new PassThrough();
  writeTarGz(entries, output).catch((error) => output.destroy(error));
  return output;
}

export default { writeTarGz, tarGzStream };
