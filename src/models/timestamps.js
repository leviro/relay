/**
 * Uniform timestamp handling for every Mongoose model.
 *
 * The WhatsApp directory models used to opt out of `createdAt` and rename
 * `updatedAt` to `lastUpdated`, so "when did this row change" was spelled three
 * different ways depending on the collection. Everything now uses Mongoose's
 * automatic `createdAt`/`updatedAt` pair; `lastUpdated` survives only as a
 * read-only virtual so documents written before this change (and any consumer
 * still reading the old name) keep working.
 */

/**
 * @param {import("mongoose").Schema} schema
 * @returns {import("mongoose").Schema} the same schema, for chaining
 */
export function withUniformTimestamps(schema) {
  schema.virtual("lastUpdated").get(function getLastUpdated() {
    return this.updatedAt ?? this.createdAt ?? null;
  });
  return schema;
}

export default { withUniformTimestamps };
