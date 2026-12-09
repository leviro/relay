/**
 * Audio Converter Utility
 * Converts audio files to OGG Opus format for WhatsApp compatibility
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createLogger } from "./logger.js";

const logger = createLogger("audio-converter");

/**
 * Build an output path next to `inputPath`, with its extension replaced by
 * `suffix` (e.g. "_trimmed.opus").
 *
 * Parsed rather than regex-replaced so it can never return the input path
 * itself (no extension, or a dot only in a directory name) - ffmpeg refuses
 * to write to the file it is reading.
 * @param {string} inputPath
 * @param {string} suffix inserted before the extension when `keepExtension`
 *   is set, otherwise replaces the extension
 * @param {{keepExtension?: boolean}} [options]
 * @returns {string}
 */
export function siblingOutputPath(
  inputPath,
  suffix,
  { keepExtension = false } = {},
) {
  const { dir, name, ext } = path.parse(inputPath);
  return path.join(dir, `${name}${suffix}${keepExtension ? ext : ""}`);
}

/**
 * Convert audio file to OGG Opus format for WhatsApp compatibility
 * @param {string} inputPath - Path to input audio file
 * @returns {Promise<string>} - Path to converted file (or original if already opus)
 */
export async function convertToOpus(inputPath) {
  // Check if file exists
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Audio file not found: ${inputPath}`);
  }

  // Get file extension
  const _ext = path.extname(inputPath).toLowerCase();

  // Create output path with .opus extension (WhatsApp prefers .opus over .ogg)
  const outputPath = siblingOutputPath(inputPath, "_converted.opus");

  return new Promise((resolve, reject) => {
    // FFmpeg command to convert to Opus format for WhatsApp
    // Advanced parameters for maximum compatibility:
    // -map 0:a:0: Select only first audio stream
    // -vn: No video (prevents stream issues)
    // -map_metadata -1: Strip all metadata
    // -ac 1: Mono audio
    // -ar 48000: 48kHz sample rate
    // -c:a libopus: Opus codec
    // -b:a 64k: Bitrate
    // -vbr on: Variable bitrate
    // -application voip: Voice optimization
    // -avoid_negative_ts make_zero: Fix timestamp issues (CRITICAL)
    // -af apad=pad_dur=0.7: Add silence padding
    const ffmpeg = spawn("ffmpeg", [
      "-y", // Overwrite
      "-i",
      inputPath, // Input
      "-map",
      "0:a:0", // First audio stream only
      "-vn", // No video
      "-map_metadata",
      "-1", // Strip metadata
      "-ac",
      "1", // Mono
      "-ar",
      "48000", // Sample rate
      "-c:a",
      "libopus", // Opus codec
      "-b:a",
      "64k", // Bitrate
      "-vbr",
      "on",
      "-application",
      "voip", // Voice optimization
      "-avoid_negative_ts",
      "make_zero", // Fix timestamps (CRITICAL)
      "-af",
      "apad=pad_dur=0.7", // Silence padding
      outputPath,
    ]);

    let stderr = "";

    ffmpeg.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    ffmpeg.on("close", (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        logger.info(`Successfully converted ${inputPath} to Opus`);
        resolve(outputPath);
      } else {
        logger.error(`FFmpeg conversion failed with code ${code}: ${stderr}`);
        reject(new Error(`Audio conversion failed: ${stderr.slice(-200)}`));
      }
    });

    ffmpeg.on("error", (error) => {
      logger.error({ err: error }, "FFmpeg process error");
      reject(new Error(`FFmpeg not available: ${error.message}`));
    });
  });
}

/**
 * Check if FFmpeg is available
 * @returns {Promise<boolean>}
 */
export async function isFFmpegAvailable() {
  return new Promise((resolve) => {
    const ffmpeg = spawn("ffmpeg", ["-version"]);

    ffmpeg.on("close", (code) => {
      resolve(code === 0);
    });

    ffmpeg.on("error", () => {
      resolve(false);
    });
  });
}

/**
 * Get audio duration in seconds using ffprobe
 * @param {string} audioPath - Path to audio file
 * @returns {Promise<number>} - Duration in seconds
 */
export async function getAudioDuration(audioPath) {
  return new Promise((resolve) => {
    const ffprobe = spawn("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      audioPath,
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
        const duration = Math.ceil(parseFloat(stdout.trim()));
        logger.debug(`Audio duration: ${duration} seconds`);
        resolve(duration);
      } else {
        logger.warn(`Could not get audio duration: ${stderr}`);
        // Return a default duration if we can't determine it
        resolve(10);
      }
    });

    ffprobe.on("error", (error) => {
      logger.warn({ err: error }, "ffprobe error, using default duration");
      resolve(10);
    });
  });
}

/**
 * Trim audio to a maximum duration for status
 * @param {string} inputPath - Path to input audio file
 * @param {number} maxSeconds - Maximum duration in seconds
 * @returns {Promise<string>} - Path to trimmed file (or original if under limit)
 */
export async function trimAudioForStatus(inputPath, maxSeconds = 60) {
  // Check if file exists
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Audio file not found: ${inputPath}`);
  }

  // Get current duration
  const duration = await getAudioDuration(inputPath);

  // If already under limit, return original
  if (duration <= maxSeconds) {
    logger.info(
      `Audio duration ${duration}s is under ${maxSeconds}s limit, no trimming needed`,
    );
    return inputPath;
  }

  // Create output path
  const outputPath = siblingOutputPath(inputPath, "_trimmed.opus");

  return new Promise((resolve, reject) => {
    // FFmpeg command to trim audio
    const ffmpeg = spawn("ffmpeg", [
      "-y", // Overwrite
      "-i",
      inputPath,
      "-t",
      String(maxSeconds), // Duration limit
      "-map",
      "0:a:0",
      "-vn",
      "-ac",
      "1",
      "-ar",
      "48000",
      "-c:a",
      "libopus",
      "-b:a",
      "64k",
      "-vbr",
      "on",
      "-application",
      "voip",
      outputPath,
    ]);

    let stderr = "";

    ffmpeg.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    ffmpeg.on("close", (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        logger.info(
          `Successfully trimmed audio to ${maxSeconds}s: ${outputPath}`,
        );
        resolve(outputPath);
      } else {
        logger.error(`FFmpeg trim failed with code ${code}: ${stderr}`);
        reject(new Error(`Audio trimming failed: ${stderr.slice(-200)}`));
      }
    });

    ffmpeg.on("error", (error) => {
      logger.error({ err: error }, "FFmpeg trim process error");
      reject(new Error(`FFmpeg not available: ${error.message}`));
    });
  });
}
