import { parseMp4 } from "../src/lib/videoMeta.js";

/**
 * Reading duration and dimensions out of an MP4 without a decoder.
 *
 * The bug this exists to prevent is specific: sent without these, a video
 * reaches Telegram as `duration: 0, w: 1, h: 1`, and the recipient sees a grey
 * box with a download arrow instead of a thumbnail. So the assertions are
 * about getting real numbers out of the container, and about returning null
 * rather than plausible-looking zeros when the file is not one we understand.
 */

/**
 * @param {string} type
 * @param {Buffer} payload
 * @returns {Buffer} a box with its 8-byte header
 */
function atom(type, payload) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(payload.length + 8, 0);
  header.write(type, 4, "latin1");
  return Buffer.concat([header, payload]);
}

/**
 * @param {number} timescale
 * @param {number} duration in timescale units
 */
function mvhd(timescale, duration) {
  const body = Buffer.alloc(100);
  body.writeUInt8(0, 0); // version 0
  body.writeUInt32BE(timescale, 12); // after version/flags(4) + times(8)
  body.writeUInt32BE(duration, 16);
  return atom("mvhd", body);
}

/**
 * @param {number} width
 * @param {number} height
 */
function tkhd(width, height) {
  const body = Buffer.alloc(84);
  body.writeUInt8(0, 0);
  // version/flags(4) + times(8) + track id(4) + reserved(4) + duration(4) = 24,
  // then reserved(8) layer(2) group(2) volume(2) reserved(2) matrix(36) = 52.
  const dimensions = 24 + 52;
  body.writeUInt32BE(width * 65536, dimensions);
  body.writeUInt32BE(height * 65536, dimensions + 4);
  return atom("tkhd", body);
}

const videoFile = (timescale, duration, tracks) =>
  Buffer.concat([
    atom("ftyp", Buffer.from("isom")),
    atom(
      "moov",
      Buffer.concat([
        mvhd(timescale, duration),
        ...tracks.map(([w, h]) => atom("trak", tkhd(w, h))),
      ]),
    ),
  ]);

describe("parseMp4", () => {
  test("reads duration in seconds from the timescale pair", () => {
    // 1000 units per second, 42500 units — 42.5 seconds, not 42500.
    const meta = parseMp4(videoFile(1000, 42_500, [[1920, 1080]]));
    expect(meta.durationSeconds).toBeCloseTo(42.5);
  });

  test("reads dimensions from 16.16 fixed point", () => {
    const meta = parseMp4(videoFile(600, 6000, [[1280, 720]]));
    expect(meta).toMatchObject({ width: 1280, height: 720 });
  });

  test("picks the video track over the audio one", () => {
    // An audio track's tkhd carries zeroes, so the larger area wins without
    // needing to inspect the codec.
    const meta = parseMp4(
      videoFile(1000, 1000, [
        [0, 0],
        [640, 480],
      ]),
    );
    expect(meta).toMatchObject({ width: 640, height: 480 });
  });

  test("survives a moov it cannot fully read", () => {
    const truncated = videoFile(1000, 5000, [[320, 240]]).subarray(0, 40);
    expect(() => parseMp4(truncated)).not.toThrow();
  });

  test("returns null for something that is not an MP4", () => {
    // Degrading to "send it as before" is correct; inventing a zero duration
    // is the exact failure this module exists to avoid.
    expect(parseMp4(Buffer.from("not a video at all"))).toBeNull();
    expect(parseMp4(Buffer.alloc(0))).toBeNull();
  });

  test("a zero timescale does not divide by zero", () => {
    const meta = parseMp4(videoFile(0, 5000, [[100, 100]]));
    expect(meta.durationSeconds).toBe(0);
    expect(meta.width).toBe(100);
  });

  test("handles a 64-bit atom size", () => {
    const inner = Buffer.concat([mvhd(1000, 2000), atom("trak", tkhd(50, 50))]);
    const header = Buffer.alloc(16);
    header.writeUInt32BE(1, 0); // size == 1 means "read the 64-bit length"
    header.write("moov", 4, "latin1");
    header.writeBigUInt64BE(BigInt(inner.length + 16), 8);
    const meta = parseMp4(Buffer.concat([header, inner]));
    expect(meta).toMatchObject({ width: 50, height: 50 });
  });
});
