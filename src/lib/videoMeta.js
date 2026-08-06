/**
 * Duration and dimensions from an MP4/QuickTime file, without ffmpeg.
 *
 * Telegram needs all three to render a video as a video. Sent without them —
 * which is what happens when the MTProto layer's own best-effort probe comes
 * up empty — the attributes go out as `duration: 0, w: 1, h: 1`, and the
 * recipient gets a grey box reading "0:00" with a download arrow instead of a
 * thumbnail. The file is intact; it just does not look like a video to the
 * client, and Telegram's servers will not generate a preview for something
 * declared to be one pixel wide.
 *
 * ffmpeg is not installed (the backup code makes the same call about
 * `mongodump`), and a decoder dependency for three integers is not a trade
 * worth making. The MP4 container keeps them in plain fixed-width fields:
 * `mvhd` holds the timescale and duration, `tkhd` holds each track's width and
 * height as 16.16 fixed point. Walking to them is a few dozen lines.
 *
 * Only ISO base media files (`.mp4`, `.m4v`, `.mov`) are understood. Anything
 * else returns null and the caller sends what it would have sent before —
 * degraded, not broken.
 */

import fsp from "node:fs/promises";

/** How much of the file to read. `moov` is normally at the head or the tail. */
const PROBE_BYTES = 512 * 1024;

/**
 * @param {string} filePath
 * @returns {Promise<{durationSeconds: number, width: number, height: number}|null>}
 */
export async function readVideoMeta(filePath) {
  let handle;
  try {
    handle = await fsp.open(filePath, "r");
    const { size } = await handle.stat();
    if (size === 0) return null;

    // The head covers a streaming-optimised file (`moov` first); the tail
    // covers one written straight through by a camera or an encoder, where
    // `moov` lands after the media data.
    const head = await readChunk(handle, 0, Math.min(PROBE_BYTES, size));
    let meta = parseMp4(head);
    if (!meta && size > PROBE_BYTES) {
      const tailStart = Math.max(0, size - PROBE_BYTES);
      meta = parseMp4(await readChunk(handle, tailStart, size - tailStart));
    }
    return meta;
  } catch {
    // A probe is an optimisation. It must never be the reason a send fails.
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

/**
 * @param {import("node:fs/promises").FileHandle} handle
 * @param {number} start
 * @param {number} length
 * @returns {Promise<Buffer>}
 */
async function readChunk(handle, start, length) {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, start);
  return buffer.subarray(0, bytesRead);
}

/**
 * @param {Buffer} buffer any slice of the file
 * @returns {{durationSeconds: number, width: number, height: number}|null}
 */
export function parseMp4(buffer) {
  const moov = findAtom(buffer, "moov", 0, buffer.length);
  if (!moov) return null;

  let durationSeconds = 0;
  const mvhd = findAtom(buffer, "mvhd", moov.start, moov.end);
  if (mvhd) {
    const parsed = parseMvhd(buffer, mvhd.start, mvhd.end);
    if (parsed) durationSeconds = parsed;
  }

  // The largest track is the video one: an audio track's tkhd carries zero
  // width and height, so it loses this comparison without being special-cased.
  let width = 0;
  let height = 0;
  for (const trak of findAtoms(buffer, "trak", moov.start, moov.end)) {
    const tkhd = findAtom(buffer, "tkhd", trak.start, trak.end);
    if (!tkhd) continue;
    const size = parseTkhd(buffer, tkhd.start, tkhd.end);
    if (size && size.width * size.height > width * height) {
      width = size.width;
      height = size.height;
    }
  }

  if (!durationSeconds && !width) return null;
  return { durationSeconds, width, height };
}

/**
 * Walk the atoms at one level, yielding those with a matching type.
 *
 * @param {Buffer} buffer
 * @param {string} type
 * @param {number} from
 * @param {number} to
 * @returns {{start: number, end: number}[]} payload bounds, header excluded
 */
function findAtoms(buffer, type, from, to) {
  const found = [];
  let offset = from;
  while (offset + 8 <= to) {
    let size = buffer.readUInt32BE(offset);
    const name = buffer.toString("latin1", offset + 4, offset + 8);
    let headerSize = 8;

    if (size === 1) {
      // 64-bit size: the real length follows the type field.
      if (offset + 16 > to) break;
      const large = buffer.readBigUInt64BE(offset + 8);
      if (large > BigInt(Number.MAX_SAFE_INTEGER)) break;
      size = Number(large);
      headerSize = 16;
    } else if (size === 0) {
      // "To end of file" — valid only for the last atom.
      size = to - offset;
    }

    if (size < headerSize) break;
    if (name === type) {
      found.push({
        start: offset + headerSize,
        end: Math.min(offset + size, to),
      });
    }
    offset += size;
  }
  return found;
}

/**
 * @returns {{start: number, end: number}|null}
 */
function findAtom(buffer, type, from, to) {
  // `moov`'s children are nested, so a shallow walk finds `mvhd` and `trak`
  // but not `tkhd`, which lives inside `trak`. Each caller searches the level
  // it actually needs, which keeps this from recursing into `mdat`.
  return findAtoms(buffer, type, from, to)[0] ?? null;
}

/**
 * @returns {number|null} duration in seconds
 */
function parseMvhd(buffer, start, end) {
  if (start + 4 > end) return null;
  const version = buffer.readUInt8(start);
  // version/flags(4), then creation and modification times whose width is what
  // the version selects.
  const base = start + 4 + (version === 1 ? 16 : 8);
  if (version === 1) {
    if (base + 12 > end) return null;
    const timescale = buffer.readUInt32BE(base);
    const duration = Number(buffer.readBigUInt64BE(base + 4));
    return timescale > 0 ? duration / timescale : null;
  }
  if (base + 8 > end) return null;
  const timescale = buffer.readUInt32BE(base);
  const duration = buffer.readUInt32BE(base + 4);
  return timescale > 0 ? duration / timescale : null;
}

/**
 * @returns {{width: number, height: number}|null}
 */
function parseTkhd(buffer, start, end) {
  if (start + 4 > end) return null;
  const version = buffer.readUInt8(start);
  // After version/flags: creation, modification, track id, reserved, duration —
  // the times and the duration widen with the version.
  const afterDuration = start + 4 + (version === 1 ? 32 : 20);
  // Then reserved(8) layer(2) alternate_group(2) volume(2) reserved(2)
  // matrix(36), and finally width and height as 16.16 fixed point.
  const dimensions = afterDuration + 16 + 36;
  if (dimensions + 8 > end) return null;

  return {
    width: Math.round(buffer.readUInt32BE(dimensions) / 65536),
    height: Math.round(buffer.readUInt32BE(dimensions + 4) / 65536),
  };
}

export default { readVideoMeta, parseMp4 };
