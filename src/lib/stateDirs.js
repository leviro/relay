import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

/**
 * The four directories `DATA_ROOT` relocates, created and proven writable
 * before anything tries to use one.
 *
 * Without this the failure arrives late and disguised. A container whose state
 * volume landed owned by root starts perfectly well — MongoDB connects, the
 * queue connects, `/health/ready` answers `ok` — and then the first upload
 * fails with `EACCES` on a path the operator has never heard of, hours later,
 * as a 500 on one endpoint. Checking at boot turns that into one line at
 * start-up naming the directory and the user.
 *
 * It is a real *write*, not a `stat`: the mode bits on a mounted volume can say
 * one thing and the kernel another (a read-only mount, a squashed uid on NFS,
 * a `no-new-privileges` sandbox). The only reliable question is whether this
 * process can actually create a file there.
 */

/** The four, in the order an operator would list them. */
export const STATE_DIRECTORIES = [
  ["data", () => config.dataDir],
  ["uploads", () => config.uploadsDir],
  ["gallery", () => config.galleryDir],
  ["logs", () => config.logsDir],
];

/**
 * Thrown when a state directory cannot be created or written to. Carries the
 * path so the caller can name it without re-deriving it.
 */
export class StateDirectoryError extends Error {
  /**
   * @param {string} message
   * @param {{dir: string, cause?: Error}} details
   */
  constructor(message, { dir, cause }) {
    super(message);
    this.name = "StateDirectoryError";
    this.dir = dir;
    this.cause = cause;
  }
}

/**
 * Create the four directories and confirm this process can write to each.
 *
 * `uploads/templates` comes along because the template media path expects it
 * and creating it here is cheaper than the first save discovering it is absent.
 *
 * @param {{mkdir?: typeof fs.mkdirSync, writeFile?: typeof fs.writeFileSync,
 *   rm?: typeof fs.rmSync}} [io] injected for the failure-path tests, which
 *   cannot make a real directory unwritable as root
 * @returns {{dir: string, path: string}[]} what was ensured, in order
 * @throws {StateDirectoryError}
 */
export function ensureStateDirectories(io = {}) {
  const mkdir = io.mkdir ?? fs.mkdirSync;
  const writeFile = io.writeFile ?? fs.writeFileSync;
  const rm = io.rm ?? fs.rmSync;

  const ensured = [];
  for (const [name, resolve] of STATE_DIRECTORIES) {
    const dir = resolve();
    try {
      // 0o700: this is the operator's media, their logs and their database
      // exports. Nothing else on the host has a reason to read it.
      mkdir(dir, { recursive: true, mode: 0o700 });
      if (name === "uploads") {
        mkdir(path.join(dir, "templates"), { recursive: true, mode: 0o700 });
      }
    } catch (error) {
      throw new StateDirectoryError(
        `Could not create ${name} directory at ${dir}. ` +
          `Check that DATA_ROOT is mounted and writable by uid ${process.getuid?.() ?? "?"}.`,
        { dir, cause: error },
      );
    }

    const probe = path.join(dir, `.write-probe-${process.pid}`);
    try {
      writeFile(probe, "");
      rm(probe, { force: true });
    } catch (error) {
      throw new StateDirectoryError(
        `${name} directory at ${dir} is not writable by uid ${process.getuid?.() ?? "?"}. ` +
          "A named volume inherits its ownership from the image directory it " +
          "is first mounted over; a bind mount does not, and has to be chowned " +
          "on the host.",
        { dir, cause: error },
      );
    }
    ensured.push({ dir: name, path: dir });
  }
  return ensured;
}

export default {
  ensureStateDirectories,
  STATE_DIRECTORIES,
  StateDirectoryError,
};
