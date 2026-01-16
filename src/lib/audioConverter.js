/**
 * Audio Converter Utility
 * Converts audio files to OGG Opus format for WhatsApp compatibility
 */

import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { createLogger } from "./logger.js";

const logger = createLogger("audio-converter");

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
  const ext = path.extname(inputPath).toLowerCase();

  // If already OGG/Opus, return as-is
  if (ext === ".ogg" || ext === ".opus") {
    logger.debug(`File ${inputPath} is already in OGG/Opus format`);
    return inputPath;
  }

  // Create output path with .ogg extension
  const outputPath = inputPath.replace(/\.[^.]+$/, "_converted.ogg");

  return new Promise((resolve, reject) => {
    // FFmpeg command to convert to OGG Opus
    // Parameters optimized for WhatsApp voice notes:
    // -ar 48000: 48kHz sample rate
    // -ac 1: Mono audio
    // -c:a libopus: Use Opus codec
    // -b:a 64k: 64kbps bitrate (good balance of quality and size)
    // -vbr on: Variable bitrate for better quality
    // -application voip: Optimize for voice
    const ffmpeg = spawn("ffmpeg", [
      "-y", // Overwrite output file
      "-i",
      inputPath, // Input file
      "-ar",
      "48000", // Sample rate
      "-ac",
      "1", // Mono
      "-c:a",
      "libopus", // Opus codec
      "-b:a",
      "64k", // Bitrate
      "-vbr",
      "on", // Variable bitrate
      "-application",
      "voip", // Voice optimization
      outputPath,
    ]);

    let stderr = "";

    ffmpeg.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    ffmpeg.on("close", (code) => {
      if (code === 0) {
        logger.info(`Successfully converted ${inputPath} to OGG Opus`);
        resolve(outputPath);
      } else {
        logger.error(`FFmpeg conversion failed with code ${code}: ${stderr}`);
        // Return original file if conversion fails
        resolve(inputPath);
      }
    });

    ffmpeg.on("error", (error) => {
      logger.error({ err: error }, "FFmpeg process error");
      // Return original file if conversion fails
      resolve(inputPath);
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
