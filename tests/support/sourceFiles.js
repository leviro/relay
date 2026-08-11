import { readdir } from "node:fs/promises";
import path from "node:path";

/**
 * Every file under `dir` with the given extension, sorted.
 *
 * `readdir(dir, {recursive: true})` rather than `glob` from
 * `node:fs/promises`: `glob` landed in Node 22, `package.json` promises
 * `>=20.19.0`, and the two suites that used it therefore failed to *load* on
 * the version this project claims to support — with a `SyntaxError` about a
 * missing export, which reads like a broken import rather than a runtime
 * floor. A local machine on Node 22 never sees it; CI on Node 20 sees nothing
 * else.
 *
 * Recursive `readdir` has been available since Node 20.1, comfortably inside
 * the floor.
 *
 * @param {string} dir absolute directory to walk
 * @param {string} extension including the dot, e.g. ".jsx"
 * @returns {Promise<string[]>} absolute paths
 */
export async function filesWithExtension(dir, extension) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return (
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
      // `parentPath` is the directory the entry was found in; on the recursive
      // walk it is what makes the path absolute rather than relative to `dir`.
      .map((entry) =>
        path.join(entry.parentPath ?? entry.path ?? dir, entry.name),
      )
      .sort()
  );
}

export default { filesWithExtension };
