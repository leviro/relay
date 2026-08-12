/**
 * "One document, keyed `default`", fetched safely.
 *
 * Three collections in this app hold exactly one row — `Settings`,
 * `TelegramAccount`, `TelegramUserSession` — each with a unique index on
 * `key`, and each had its own copy of the same getter:
 *
 *     let doc = await Model.findOne({ key: "default" }).lean();
 *     if (!doc) doc = (await Model.create({ key: "default" })).toObject();
 *
 * That is a read-then-write against a uniqueness constraint. Two callers
 * arriving before the document exists both see nothing, both insert, and the
 * loser throws `E11000 duplicate key error`.
 *
 * It is not a theoretical interleaving. `getGalleryLimit` awaits
 * `getSettings()` and `getGalleryUsage()` in one `Promise.all`, and the second
 * reaches `getSettings()` through `getGalleryQuotaBytes()` — so a *single
 * request* raced itself, and on a fresh installation
 * `GET /api/gallery/storage/limit` answered 500 until something else happened
 * to create the row. The API and the worker booting together do the same thing
 * across process boundaries, on the two documents that hold the Telegram bot
 * token and the encrypted MTProto session.
 *
 * The window is exactly "before the first document exists", which is why it
 * survived: every database anybody looked at had one already.
 */

/**
 * Read the singleton, creating it if this is the first time.
 *
 * @param {import("mongoose").Model} Model
 * @param {string} [key]
 * @returns {Promise<object>} a lean document
 */
export async function getOrCreateSingleton(Model, key = "default") {
  // The read stays a read. These run on hot paths — every notification, every
  // working-hours check, every Telegram send — and after the first boot the
  // document is always there. Turning that into a `findAndModify` for ever, to
  // fix a once-per-installation race, would be the wrong trade.
  const existing = await Model.findOne({ key }).lean();
  if (existing) return existing;

  try {
    // `$setOnInsert` writes nothing to an existing document, so a caller that
    // lost the race does not reset what the winner stored. Mongoose applies the
    // schema defaults on insert (`setDefaultsOnInsert`, on by default), which
    // is what `create()` did.
    return await Model.findOneAndUpdate(
      { key },
      { $setOnInsert: { key } },
      { upsert: true, returnDocument: "after", lean: true },
    );
  } catch (error) {
    // MongoDB's own documentation is explicit that concurrent upserts on a
    // unique index can still raise a duplicate key error — the insert and the
    // index check are not one atomic step. The loser's document is already
    // there, so re-reading is the whole recovery.
    if (error?.code !== 11000) throw error;
    return Model.findOne({ key }).lean();
  }
}

export default { getOrCreateSingleton };
