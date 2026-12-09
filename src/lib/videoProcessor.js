/**
 * Video Processing Utility
 * Trims videos for WhatsApp status (max 90 seconds)
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { siblingOutputPath } from "./audioConverter.js";
import { createLogger } from "./logger.js";

const logger = createLogger("video-processor");

// WhatsApp status video limit in seconds.
const STATUS_VIDEO_MAX_DURATION = 90;

/**
 * Get video duration in seconds using ffprobe
 * @param {string} videoPath - Path to video file
 * @returns {Promise<number>} - Duration in seconds
 */
export async function getVideoDuration(videoPath) {
  return new Promise((resolve) => {
    const ffprobe = spawn("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      videoPath,
    ]);

    let stdout = "";
    let stderr = "";

    ffprobe.stdout.on("data", (data) => {
      stdout += data.toString();
    });

    ffprobe.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    ffprobe.on("close", (code) => {
      if (code === 0 && stdout.trim()) {
        const duration = parseFloat(stdout.trim());
        logger.debug(`Video duration: ${duration} seconds`);
        resolve(duration);
      } else {
        logger.warn(`Could not get video duration: ${stderr}`);
        // Return 0 if we can't determine it
        resolve(0);
      }
    });

    ffprobe.on("error", (error) => {
      logger.warn({ err: error }, "ffprobe error, returning 0");
      resolve(0);
    });
  });
}

/**
 * Pick a muxer (`-f`) for an output path that has no extension.
 *
 * ffmpeg chooses the output container from the file extension; without one it
 * fails with "Unable to choose an output format". Map the input's probed
 * container (ffprobe `format=format_name`) to a muxer that can hold the same
 * streams, since the trim copies them.
 * @param {string} formatName ffprobe format_name, e.g. "mov,mp4,m4a,3gp,3g2,mj2"
 * @param {string[]} [videoCodecs]
 * @returns {string|null}
 */
export function muxerForFormatName(formatName, videoCodecs = []) {
  const names = String(formatName || "")
    .split(",")
    .map((n) => n.trim());
  if (names.includes("webm")) {
    // ffprobe reports "matroska,webm" for both; only VP8/VP9/AV1 fit in WebM.
    const webmCodecs = new Set(["vp8", "vp9", "av1"]);
    return videoCodecs.length > 0 && videoCodecs.every((c) => webmCodecs.has(c))
      ? "webm"
      : "matroska";
  }
  if (names.includes("mp4")) return "mp4";
  const byName = {
    matroska: "matroska",
    avi: "avi",
    mpegts: "mpegts",
    "3gp": "3gp",
    mov: "mov",
  };
  for (const n of names) {
    if (byName[n]) return byName[n];
  }
  return null;
}

/**
 * Probe the container format (and video codecs) of a file.
 * @param {string} filePath
 * @returns {Promise<string|null>} muxer name, or null if unknown
 */
function probeOutputMuxer(filePath) {
  return new Promise((resolve) => {
    const ffprobe = spawn("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=format_name:stream=codec_type,codec_name",
      "-of",
      "json",
      filePath,
    ]);
    let stdout = "";
    ffprobe.stdout.on("data", (data) => {
      stdout += data.toString();
    });
    const done = () => {
      try {
        const info = JSON.parse(stdout);
        const videoCodecs = (info.streams || [])
          .filter((st) => st.codec_type === "video")
          .map((st) => st.codec_name);
        resolve(muxerForFormatName(info.format?.format_name, videoCodecs));
      } catch {
        resolve(null);
      }
    };
    ffprobe.on("close", done);
    ffprobe.on("error", () => resolve(null));
  });
}

/**
 * Trim video to specified duration for WhatsApp status
 * @param {string} inputPath - Path to input video file
 * @param {number} maxDuration - Maximum duration in seconds (default: 90)
 * @returns {Promise<string>} - Path to trimmed file (or original if already short enough)
 */
export async function trimVideoForStatus(
  inputPath,
  maxDuration = STATUS_VIDEO_MAX_DURATION,
) {
  // Check if file exists
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Video file not found: ${inputPath}`);
  }

  // Get video duration
  const duration = await getVideoDuration(inputPath);

  // If video is already short enough, return original path
  if (duration > 0 && duration <= maxDuration) {
    logger.info(
      `Video is ${duration}s, under ${maxDuration}s limit - no trimming needed`,
    );
    return inputPath;
  }

  // Create output path next to the input, keeping its extension (the streams
  // are copied). String.replace(ext, ...) used to prepend "_trimmed" when the
  // file had no extension, and replaced the first matching text anywhere in
  // the path (e.g. a directory named "mp4.x") when it appeared earlier.
  const outputPath = siblingOutputPath(inputPath, "_trimmed", {
    keepExtension: true,
  });

  logger.info(`Trimming video from ${duration}s to ${maxDuration}s`);

  // An output without an extension needs an explicit muxer.
  const outputMuxer = path.extname(outputPath)
    ? null
    : await probeOutputMuxer(inputPath);

  return new Promise((resolve, _reject) => {
    // FFmpeg command to trim video
    // -t: Duration to process
    // -c copy: Copy streams without re-encoding (faster)
    // -avoid_negative_ts make_zero: Fix timestamp issues
    const ffmpeg = spawn("ffmpeg", [
      "-y", // Overwrite
      "-i",
      inputPath, // Input
      "-t",
      maxDuration.toString(), // Duration limit
      "-c",
      "copy", // Copy without re-encoding
      "-avoid_negative_ts",
      "make_zero", // Fix timestamps
      ...(outputMuxer ? ["-f", outputMuxer] : []),
      outputPath,
    ]);

    let stderr = "";

    ffmpeg.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    ffmpeg.on("close", (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        logger.info(`Successfully trimmed video to ${maxDuration}s`);
        resolve(outputPath);
      } else {
        logger.error(`FFmpeg trim failed with code ${code}: ${stderr}`);
        // Return original if trimming fails
        logger.warn("Returning original video path");
        resolve(inputPath);
      }
    });

    ffmpeg.on("error", (error) => {
      logger.error({ err: error }, "FFmpeg process error");
      // Return original if FFmpeg not available
      logger.warn("FFmpeg not available, returning original video path");
      resolve(inputPath);
    });
  });
}

export default {
  getVideoDuration,
  trimVideoForStatus,
  STATUS_VIDEO_MAX_DURATION,
};
