import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config } from "../src/lib/config.js";
import {
  ensureStateDirectories,
  STATE_DIRECTORIES,
  StateDirectoryError,
} from "../src/lib/stateDirs.js";

/**
 * The boot-time check that a `DATA_ROOT` mount is actually usable.
 *
 * The failure it exists to convert is a quiet one. A container whose state
 * volume arrived owned by root starts perfectly: MongoDB connects, BullMQ
 * connects, `/health/ready` answers `ok`, and the operator sees a working
 * dashboard. The first upload then fails with `EACCES` on a path nobody has
 * heard of — hours later, as a 500 on one endpoint, with no connection back to
 * the deployment that caused it.
 *
 * So the two things worth asserting here are that the happy path really does
 * create all four directories, and that each way of failing produces an error
 * naming the directory rather than an `EACCES` from three frames down.
 */

/** A throwaway root, so nothing here touches the real (already temporary) one. */
let sandbox;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "state-dirs-"));
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe("the happy path", () => {
  test("creates all four directories and reports them in order", () => {
    // The real `config` paths, which under `tests/setup.js` are already inside
    // a temporary root — creating them again is idempotent and proves the
    // function is wired to config rather than to a literal.
    const ensured = ensureStateDirectories();

    expect(ensured.map((entry) => entry.dir)).toEqual([
      "data",
      "uploads",
      "gallery",
      "logs",
    ]);
    for (const { path: dir } of ensured) {
      expect(fs.statSync(dir).isDirectory()).toBe(true);
    }
  });

  test("creates uploads/templates too", () => {
    ensureStateDirectories();
    expect(
      fs.statSync(path.join(config.uploadsDir, "templates")).isDirectory(),
    ).toBe(true);
  });

  test("leaves no probe file behind", () => {
    ensureStateDirectories();
    for (const [, resolve] of STATE_DIRECTORIES) {
      const probes = fs
        .readdirSync(resolve())
        .filter((name) => name.startsWith(".write-probe-"));
      expect(probes).toEqual([]);
    }
  });

  test("is idempotent — a second call over existing directories succeeds", () => {
    ensureStateDirectories();
    expect(() => ensureStateDirectories()).not.toThrow();
  });

  test("probes every directory, not just the first", () => {
    // A loop that returns early would still pass every assertion above.
    const probed = [];
    ensureStateDirectories({
      mkdir: (dir) => fs.mkdirSync(dir, { recursive: true }),
      writeFile: (file) => {
        probed.push(path.dirname(file));
        fs.writeFileSync(file, "");
      },
      rm: (file) => fs.rmSync(file, { force: true }),
    });

    expect(probed).toEqual(STATE_DIRECTORIES.map(([, resolve]) => resolve()));
  });
});

describe("a directory that cannot be created", () => {
  /**
   * The io is injected because the alternative is making a real directory
   * unwritable, and CI frequently runs as root — where `chmod 000` is simply
   * ignored and the test would pass by not failing.
   */
  const refuse = () => {
    const error = new Error("EACCES: permission denied, mkdir '/app/state'");
    error.code = "EACCES";
    throw error;
  };

  test("throws a StateDirectoryError naming the path", () => {
    let thrown;
    try {
      ensureStateDirectories({ mkdir: refuse });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(StateDirectoryError);
    expect(thrown.dir).toBe(config.dataDir);
    expect(thrown.message).toContain(config.dataDir);
    // And says what to check, because "EACCES" alone sends an operator to the
    // application logs rather than to the mount.
    expect(thrown.message).toContain("DATA_ROOT");
  });

  test("keeps the original error as the cause", () => {
    // Losing it would mean an operator could not tell EACCES from EROFS from
    // ENOSPC, which are three different repairs.
    expect.assertions(1);
    try {
      ensureStateDirectories({ mkdir: refuse });
    } catch (error) {
      expect(error.cause.code).toBe("EACCES");
    }
  });

  test("stops at the first failure rather than reporting the last", () => {
    // `data` is first, so a failure there must not be masked by `logs`
    // succeeding afterwards.
    const attempted = [];
    expect(() =>
      ensureStateDirectories({
        mkdir: (dir) => {
          attempted.push(dir);
          refuse();
        },
      }),
    ).toThrow(StateDirectoryError);
    expect(attempted).toEqual([config.dataDir]);
  });
});

describe("a directory that exists but is not writable", () => {
  /**
   * The case a `stat` would miss, and the reason the check is a real write.
   * A read-only mount, an NFS export squashing the uid, or a volume created
   * over a path that did not exist in the image all present as a directory
   * whose mode bits look fine and whose `writeFile` fails.
   */
  const readOnly = {
    mkdir: (dir) => fs.mkdirSync(dir, { recursive: true }),
    writeFile: () => {
      const error = new Error("EROFS: read-only file system");
      error.code = "EROFS";
      throw error;
    },
  };

  test("throws rather than reporting the directory as ready", () => {
    let thrown;
    try {
      ensureStateDirectories(readOnly);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(StateDirectoryError);
    expect(thrown.dir).toBe(config.dataDir);
    expect(thrown.message).toMatch(/not writable/);
    expect(thrown.cause.code).toBe("EROFS");
  });

  test("explains the named-volume ownership rule in the message", () => {
    // This is the actual repair for the most common form of the failure, and
    // it is not guessable from `EACCES`.
    try {
      ensureStateDirectories(readOnly);
    } catch (error) {
      expect(error.message).toMatch(/named volume/i);
      expect(error.message).toMatch(/bind mount/i);
    }
  });
});

describe("the directory list", () => {
  test("is exactly what DATA_ROOT is documented to relocate", () => {
    // `docs/DEPLOYMENT.md`, `compose.yaml` and the Dockerfile all name these
    // four. A fifth added to the app without being added here would be created
    // lazily by whichever writer got there first — on the container's writable
    // layer if the mount is wrong, which is the failure this file is about.
    expect(STATE_DIRECTORIES.map(([name]) => name)).toEqual([
      "data",
      "uploads",
      "gallery",
      "logs",
    ]);
  });

  test("resolves lazily, so config is read when called rather than imported", () => {
    for (const [name, resolve] of STATE_DIRECTORIES) {
      expect(typeof resolve).toBe("function");
      expect(path.basename(resolve())).toBe(name);
    }
  });
});
