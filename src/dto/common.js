/**
 * DTO primitives.
 *
 * Two rules hold for every DTO in this directory:
 *
 *  1. **Explicit fields only.** A DTO never spreads a Mongoose document, so
 *     `__v`, `passwordHash`, `keyHash`, Baileys auth blobs and any field added
 *     to a schema later can't leak into an HTTP response by accident.
 *  2. **Dates are ISO strings or `null`.** Every date goes through `toIso()`
 *     (see src/lib/dates.js), so the client never has to guess whether a field
 *     is an epoch, a Date, or missing.
 *
 * Each module also exports the matching `*_FIELDS` projection so the query that
 * feeds the DTO asks MongoDB for exactly those fields and nothing more.
 */

import { toIso } from "../lib/dates.js";

/**
 * Stringify a Mongo `_id` (or an already-mapped `id`).
 *
 * @param {object|null|undefined} doc
 * @returns {string|null}
 */
export function idOf(doc) {
  const raw = doc?._id ?? doc?.id;
  return raw === null || raw === undefined ? null : String(raw);
}

/** Re-exported so DTO modules need a single import. */
export { toIso as iso };

/**
 * Map an array through a DTO mapper, dropping anything that maps to nullish.
 *
 * @template T
 * @param {unknown} docs
 * @param {(doc: object) => T} mapper
 * @returns {T[]}
 */
export function mapList(docs, mapper) {
  if (!Array.isArray(docs)) return [];
  const mapped = [];
  for (const doc of docs) {
    const dto = mapper(doc);
    if (dto) mapped.push(dto);
  }
  return mapped;
}

/**
 * Build a Mongoose projection object from a field list. `_id` is always
 * included because every DTO exposes it as `id`.
 *
 * @param {string[]} fields
 * @returns {Record<string, 1>}
 */
export function projection(fields) {
  const projected = { _id: 1 };
  for (const field of fields) projected[field] = 1;
  return projected;
}

/**
 * Coerce to a finite number with a default — guards against `NaN` reaching the
 * client from a partially-written document.
 *
 * @param {unknown} value
 * @param {number} [fallback]
 * @returns {number}
 */
export function num(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export default { idOf, iso: toIso, mapList, projection, num };
