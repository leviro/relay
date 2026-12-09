import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { siblingOutputPath } from "../src/lib/audioConverter.js";
import {
  getVideoDuration,
  muxerForFormatName,
  trimVideoForStatus,
} from "../src/lib/videoProcessor.js";

/**
 * trimVideoForStatus built its output with `inputPath.replace(ext, ...)`.
 * String.replace with an empty string inserts at the start, so a file without
 * an extension got its path prefixed with "_trimmed"; and when the extension
 * text appeared earlier in the path (a directory like ".mp4-cache"), the
 * first occurrence was rewritten instead of the file name's extension.
 */

describe("siblingOutputPath with keepExtension", () => {
  const keep = (input) =>
    siblingOutputPath(input, "_trimmed", { keepExtension: true });

  it("inserts the suffix before the extension", () => {
    expect(keep("/tmp/a/clip.mp4")).toBe(
      path.join("/tmp/a", "clip_trimmed.mp4"),
    );
  });

  it("appends the suffix when the file has no extension", () => {
    expect(keep("/tmp/a/clip")).toBe(path.join("/tmp/a", "clip_trimmed"));
  });

  it("does not touch directories that contain the extension text", () => {
    expect(keep("/tmp/.mp4-cache/clip.mp4")).toBe(
      path.join("/tmp/.mp4-cache", "clip_trimmed.mp4"),
    );
  });

  it("never returns the input path", () => {
    for (const input of ["/tmp/a/clip.mp4", "/tmp/a/clip", "/tmp/a.b/clip"]) {
      expect(keep(input)).not.toBe(input);
    }
  });
});

describe("muxerForFormatName", () => {
  it("maps the MP4 family to the mp4 muxer", () => {
    expect(muxerForFormatName("mov,mp4,m4a,3gp,3g2,mj2", ["h264"])).toBe("mp4");
  });

  it("tells WebM and Matroska apart by the video codec", () => {
    expect(muxerForFormatName("matroska,webm", ["vp9"])).toBe("webm");
    expect(muxerForFormatName("matroska,webm", ["h264"])).toBe("matroska");
  });

  it("returns null for unknown containers", () => {
    expect(muxerForFormatName("something", [])).toBeNull();
    expect(muxerForFormatName(undefined, [])).toBeNull();
  });
});

const hasFfmpeg =
  spawnSync("ffmpeg", ["-version"]).status === 0 &&
  spawnSync("ffprobe", ["-version"]).status === 0;

// CI runners have no ffmpeg; the real-binary checks run wherever it exists.
(hasFfmpeg ? describe : describe.skip)("trimVideoForStatus (ffmpeg)", () => {
  let root;

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "relay-vtrim-"));
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  // 95s of video: over the 90s status limit, so the trim path is exercised.
  function makeVideo(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const gen = spawnSync("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc=size=64x64:rate=5:duration=95",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-f",
      "mp4",
      file,
    ]);
    expect(gen.status).toBe(0);
  }

  it.each([
    ["plain name with extension", "clip.mp4"],
    ["no extension", "clip"],
    ["directory containing the extension text", ".mp4-cache/clip.mp4"],
  ])(
    "trims into a new file next to the input: %s",
    async (_label, rel) => {
      const input = path.join(root, rel);
      makeVideo(input);
      const before = fs.statSync(input).size;

      const output = await trimVideoForStatus(input, 90);

      expect(output).not.toBe(input);
      expect(path.dirname(output)).toBe(path.dirname(input));
      expect(fs.existsSync(output)).toBe(true);
      expect(fs.statSync(input).size).toBe(before);
      const duration = await getVideoDuration(output);
      expect(duration).toBeGreaterThan(80);
      expect(duration).toBeLessThanOrEqual(93);
    },
    60_000,
  );

  it.each([
    ["webm", "webm", "libvpx"],
    ["matroska", "matroska", "libx264"],
  ])(
    "trims an extension-less %s file with an explicit muxer",
    async (_label, format, codec) => {
      const input = path.join(root, `noext-${format}`);
      const gen = spawnSync("ffmpeg", [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=64x64:rate=5:duration=95",
        "-c:v",
        codec,
        "-pix_fmt",
        "yuv420p",
        "-f",
        format,
        input,
      ]);
      expect(gen.status).toBe(0);

      const output = await trimVideoForStatus(input, 90);

      expect(output).toBe(path.join(root, `noext-${format}_trimmed`));
      expect(fs.existsSync(output)).toBe(true);
      const duration = await getVideoDuration(output);
      expect(duration).toBeGreaterThan(80);
      expect(duration).toBeLessThanOrEqual(93);
    },
    60_000,
  );

  it("returns the original path when already under the limit", async () => {
    const input = path.join(root, "short.mp4");
    spawnSync("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc=size=64x64:rate=5:duration=3",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      input,
    ]);
    await expect(trimVideoForStatus(input, 90)).resolves.toBe(input);
  }, 60_000);
});
