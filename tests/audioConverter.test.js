import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  getAudioDuration,
  siblingOutputPath,
  trimAudioForStatus,
} from "../src/lib/audioConverter.js";

/**
 * Status audio longer than 60s is trimmed before it is sent. The output path
 * used to be built with a double-escaped regex (`/\\.[^.]+$/`) that never
 * matched, so it equalled the input path and ffmpeg refused to overwrite the
 * file it was reading — every status voice note over a minute failed.
 */

describe("siblingOutputPath", () => {
  it("replaces the extension with the suffix", () => {
    expect(siblingOutputPath("/tmp/a/voice.ogg", "_trimmed.opus")).toBe(
      path.join("/tmp/a", "voice_trimmed.opus"),
    );
  });

  it("never returns the input path", () => {
    for (const input of [
      "/tmp/a/voice.opus",
      "/tmp/a/voice",
      "/tmp/dir.with.dots/voice",
      "/tmp/a/voice.tar.gz",
    ]) {
      expect(siblingOutputPath(input, "_trimmed.opus")).not.toBe(input);
    }
  });

  it("keeps the output in the input's directory", () => {
    const out = siblingOutputPath("/tmp/dir.with.dots/voice", "_trimmed.opus");
    expect(path.dirname(out)).toBe("/tmp/dir.with.dots");
    expect(path.basename(out)).toBe("voice_trimmed.opus");
  });
});

const hasFfmpeg =
  spawnSync("ffmpeg", ["-version"]).status === 0 &&
  spawnSync("ffprobe", ["-version"]).status === 0;

// CI runners have no ffmpeg; the real-binary check runs wherever it exists.
(hasFfmpeg ? describe : describe.skip)("trimAudioForStatus (ffmpeg)", () => {
  let dir;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "relay-trim-"));
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("trims audio over the limit into a new file", async () => {
    const input = path.join(dir, "long.opus");
    const gen = spawnSync("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=75",
      "-c:a",
      "libopus",
      "-b:a",
      "24k",
      input,
    ]);
    expect(gen.status).toBe(0);

    const output = await trimAudioForStatus(input, 60);

    expect(output).not.toBe(input);
    expect(fs.existsSync(output)).toBe(true);
    expect(fs.existsSync(input)).toBe(true);
    const duration = await getAudioDuration(output);
    expect(duration).toBeGreaterThan(55);
    expect(duration).toBeLessThanOrEqual(61);
  }, 30_000);

  it("returns the original path when already under the limit", async () => {
    const input = path.join(dir, "short.opus");
    spawnSync("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=5",
      "-c:a",
      "libopus",
      input,
    ]);
    await expect(trimAudioForStatus(input, 60)).resolves.toBe(input);
  }, 30_000);
});
