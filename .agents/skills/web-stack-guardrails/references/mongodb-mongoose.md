# MongoDB & Mongoose

**Default classification: [SHOULD]**, except items marked [MUST] (data loss, injection, race conditions) and [CONTEXTUAL].

## Contents
- [Removed APIs by version](#removed-apis-by-version)
- [Connection](#connection)
- [Schema design](#schema-design)
- [Query performance](#query-performance)
- [Indexes](#indexes)
- [Aggregation](#aggregation)
- [Concurrency and transactions](#concurrency-and-transactions)
- [Security specifics](#security-specifics)

---

## Removed APIs by version

Check `package.json` for the Mongoose major before writing queries. Each of these still appears constantly in generated code.

**Removed in Mongoose 7:**
- **Callbacks are gone entirely.** `Model.find({}, (err, docs) => {})` throws. Everything is a promise.
- `mongoose.connect(uri, cb)` — await it instead.
- `update()` → `updateOne()` / `updateMany()`
- `remove()` → `deleteOne()` / `deleteMany()`
- `Model.count()` → `countDocuments()` (accurate, respects filter) or `estimatedDocumentCount()` (fast, whole collection, no filter)

**Removed in Mongoose 8:**
- `findOneAndRemove()` → `findOneAndDelete()`; `findByIdAndRemove()` → `findByIdAndDelete()`
- `rawResult: true` → `includeResultMetadata: true`
- `overwrite` option on `findOneAndUpdate()` → use `replaceOne()`
- `doc.deleteOne()` now returns a query, not a promise of the doc
- The `id` setter was removed

**Removed/changed in Mongoose 9:**
- **`pre` middleware no longer receives `next()`.** Write `schema.pre('save', async function () { ... })` and just return. Calling `next()` will throw.
- Query filter types are strictly checked in TypeScript — `find({ age: 'not a number' })` is now a compile error. Use `as QueryFilter<T>` when working with generics.
- `useDb(name, { noListener: true })` removed; second arg only supports `{ useCache }`.
- `use$geoWithin` removed.

**Connection options that no longer exist** (they were removed with driver v4/v6 and are now ignored or throw):
`useNewUrlParser`, `useUnifiedTopology`, `useCreateIndex`, `useFindAndModify`. If generated code contains these, it was copied from a 2020 tutorial and the rest of it is probably 2020-era too.

**Always set `strictQuery` explicitly** — the default flipped between majors and leaving it implicit means your filters behave differently across versions.

## Connection

Connect **once at boot**, reuse the pool. A `new MongoClient` or `mongoose.connect` per request exhausts connections within minutes.

```js
await mongoose.connect(env.MONGO_URI, {
  maxPoolSize: 20,
  serverSelectionTimeoutMS: 5_000,  // fail fast instead of hanging 30s
  socketTimeoutMS: 45_000,
  autoIndex: env.NODE_ENV !== 'production',
});
```

**`autoIndex: true` in production is a foot-gun.** On every boot Mongoose issues index builds; on a large collection that can lock or spike CPU. Build indexes through a migration and turn autoIndex off in prod.

On **serverless** (Vercel, Lambda), cache the connection promise on `globalThis` so warm invocations reuse it, and never await a fresh connect per handler.

Listen for `connection.on('error')` and `'disconnected'` and log them. Silent reconnect loops are invisible until the pager goes off.

## Schema design

- **`{ timestamps: true }`** on essentially every schema. Retrofitting `createdAt` later is painful.
- **`select: false` on secrets** — password hashes, refresh tokens, API keys, OTP codes — so they never appear in a stray `.find()` that gets serialized into a response.
- **Validate at the schema level too**, not only in the app. `required`, `enum`, `min`/`max`, `match`. The app-layer validator can be bypassed by a script, a migration, or a second service.
- **Money is `Decimal128` or an integer of minor units.** Never `Number`.
- **Don't let arrays grow unbounded.** A 16MB document limit is real, and a document with 50k embedded items has terrible update performance. If it grows per-user-action (comments, events, logs), it belongs in its own collection with an index on the parent id.
- **Embed vs reference:** embed when the data is read together, bounded, and doesn't need to be queried independently. Reference otherwise. Duplicating a `userName` alongside `userId` is legitimate denormalization for read-heavy lists — just have a plan for updating it.
- **Give your `enum`s names** — a bare array of strings scattered across schema, DTO, and frontend drifts apart.
- Set `versionKey: false` if you're not using optimistic concurrency, or actually use `__v` — but don't leave it half-used.

## Query performance

**N+1 is the number one generated-code performance bug:**

```js
// Broken — one round trip per order, per request
for (const order of orders) {
  order.user = await User.findById(order.userId);
}

// Fixed — two round trips total
const users = await User.find({ _id: { $in: orders.map(o => o.userId) } })
  .select('name email').lean();
const byId = new Map(users.map(u => [String(u._id), u]));
orders.forEach(o => { o.user = byId.get(String(o.userId)); });
```

**`.lean()` for anything read-only.** Skipping hydration into full Mongoose documents is often 3–5x faster and dramatically lower memory. Only skip `.lean()` when you need virtuals, getters, or `.save()`.

**`.select()` always.** Fetching whole documents to use two fields wastes network, memory, and JSON serialization time — and is how password hashes end up in API responses.

**[MUST] Never return an unbounded collection.** Every list endpoint needs a hard ceiling (`Math.min(limit, 100)`) — that part is a denial-of-service guard, not a preference. **[CONTEXTUAL]** Whether the endpoint exposes *user-facing pagination* is a product decision: a settings list of six rows doesn't need page controls, it needs a limit.

**Deep `skip` pagination degrades linearly** — `skip(100000)` makes the server walk 100k documents. For infinite scroll or large datasets use keyset/cursor pagination:

```js
const filter = cursor ? { _id: { $lt: new Types.ObjectId(cursor) } } : {};
const items = await Model.find(filter).sort({ _id: -1 }).limit(limit + 1).lean();
```

**Filter in the query, not in JavaScript.** `(await Model.find()).filter(x => x.active)` pulls the whole collection over the wire.

**Watch `populate` depth.** Nested populate issues a query per level; always pair it with `.select()`, and consider `$lookup` in an aggregation when you need to filter or sort on the joined data.

**`findOneAndUpdate` returns the document *before* the update by default** — the number-one silent bug in generated Mongoose code, because the call succeeds and the response just contains stale data.

```js
// Returns the OLD document
await Model.findOneAndUpdate(filter, update);

// Returns the updated one. `returnDocument: 'after'` is the driver-aligned
// spelling and the one to prefer; `new: true` is the Mongoose-specific alias
// and still works, but the two options in the same codebase invite confusion.
await Model.findOneAndUpdate(filter, update, { returnDocument: 'after' });
```

Related options worth setting explicitly rather than relying on defaults: `runValidators: true` (schema validators do **not** run on update queries by default — a huge gap, since `findOneAndUpdate` will happily write a value the schema forbids), `upsert`, `setDefaultsOnInsert`, and `includeResultMetadata` when you need to know whether it inserted or updated.

**Cast `ObjectId` before querying.** An invalid id string throws a `CastError` that a naive handler turns into a 500 — it should be a 400. Validate with `Types.ObjectId.isValid()` at the boundary.

## Indexes

Missing indexes are the most common cause of "it was fast in dev, it's dead in prod" — 1,000 seed documents hide everything.

- **Every field used in a query filter, sort, or join needs index coverage.**
- **ESR (Equality → Sort → Range) is a guideline, not a law.** For `find({ hotelId, status }).sort({ createdAt: -1 })` it gives `{ hotelId: 1, status: 1, createdAt: -1 }`, which is right most of the time. When the range predicate is far more selective than the sort field, ERS can win — the sort then costs an in-memory pass but scans far fewer keys. Decide with `explain('executionStats')`, not with the mnemonic.

- **Duplicate indexes are the most common Mongoose index bug.** Declaring an index twice creates two identical indexes: double the write cost, double the RAM, and a Mongoose warning most people scroll past.

```js
// Broken — this creates TWO indexes on `email`
const schema = new Schema({
  email: { type: String, unique: true },   // `unique` implicitly builds an index
});
schema.index({ email: 1 }, { unique: true }); // ...and here it is again
```

Pick one place and stay there. The common convention: `unique: true` / `index: true` inline for single-field indexes, `schema.index()` for compound and for anything with options (partial, TTL, collation). Also watch for a compound index that a prefix already covers — `{ userId: 1 }` is redundant if `{ userId: 1, createdAt: -1 }` exists. Audit with `db.collection.getIndexes()` on the real database, not by reading the schema file; indexes created by an old deploy don't disappear when you delete the line.

- Note that `unique: true` is an **index**, not a validator — it produces an `E11000` driver error, not a Mongoose `ValidationError`, so the error handler has to map it explicitly.
- A compound index covers prefixes of itself. `{ a, b, c }` also serves `{ a }` and `{ a, b }` — so don't create those separately.
- **Verify with `.explain('executionStats')`.** `COLLSCAN` on a real collection is a bug. Check that `totalDocsExamined` is close to `nReturned`.
- Unique indexes for uniqueness — application-level "check then insert" is a race condition, always.
- **TTL indexes** for sessions, OTPs, and temporary tokens instead of a cleanup cron.
- Partial and sparse indexes for optional fields, to keep the index small.
- Text search: MongoDB text indexes are limited (one per collection, weak relevance). If search is a real feature, use Atlas Search or a dedicated engine.
- Indexes cost write throughput and RAM. Don't index everything reflexively — index what queries actually use, and drop unused ones.

## Aggregation

- **`$match` first**, before `$lookup`/`$unwind`/`$project`, so it can use an index. A `$match` after a `$lookup` scans everything.
- `$project` early to shrink documents flowing through the pipeline.
- `$lookup` on an unindexed foreign field is a nested loop over the whole collection.
- `$unwind` on a large array multiplies your document count — check what the stage cardinality actually is.
- Use `allowDiskUse` deliberately, and know that hitting it means the pipeline exceeded 100MB in memory and is now slow.
- `$facet` for "results + total count" in a single round trip instead of two queries.
- **Never build a pipeline by string-concatenating user input.** Pass values as parameters into the object structure.
- `$where` and `mapReduce`: don't. `$where` executes JavaScript server-side and is both slow and a code-injection vector.

## Concurrency and transactions

**Read-modify-write is a race condition:**

```js
// Broken — two concurrent requests both read 5, both write 6. One increment lost.
const doc = await Model.findById(id);
doc.count += 1;
await doc.save();

// Correct — atomic, server-side
await Model.updateOne({ _id: id }, { $inc: { count: 1 } });
```

The same applies to array manipulation (`$push`, `$addToSet`, `$pull`) and to "check availability then book" flows — do it as a single conditional `findOneAndUpdate` with the condition in the filter:

```js
const booked = await Room.findOneAndUpdate(
  { _id: roomId, availableCount: { $gt: 0 } },
  { $inc: { availableCount: -1 } },
  { returnDocument: 'after' },
);
if (!booked) throw new ConflictError('Room no longer available');
```

**Transactions require a replica set** (Atlas has one; a bare local `mongod` does not). When you need multi-document atomicity, use a session and pass it to *every* operation inside — a query missing `{ session }` silently runs outside the transaction, which is a bug that only shows under rollback.

**Transaction rules that get broken silently:**

- **Every operation inside must receive `{ session }`.** One query that forgets it runs on a different connection, outside the transaction — it won't roll back, and the bug only appears on the failure path nobody tested.
- A transaction has a **60-second default limit** (`transactionLifetimeLimitSeconds`) and holds locks for its whole duration. Never put an HTTP call, a queue publish, an email send, or user input inside one. Do the external work before or after, never during.
- Use `withTransaction()` rather than hand-rolling `startTransaction`/`commit`/`abort` — it handles the `TransientTransactionError` and `UnknownTransactionCommitResult` retry labels, which a manual implementation almost always omits.
- **`withTransaction` retries the callback.** The callback must therefore be safe to run more than once — no incrementing a counter in JS, no appending to an array captured from outside, no sending anything.
- Always `session.endSession()` in a `finally`.
- Keep them short and few. Transactions in MongoDB are a correctness tool for the rare multi-document case, not a default wrapper — a single atomic `findOneAndUpdate` is faster and simpler when it fits.

**Idempotency is the alternative when a transaction doesn't apply**, and applies far more often than people expect: retried HTTP requests, redelivered webhooks, BullMQ jobs that run twice after a worker restart, a user double-clicking submit.

```js
// Unique index on `idempotencyKey` turns "did this already happen?"
// into a database guarantee instead of a check-then-act race.
try {
  await Payment.create({ idempotencyKey: key, orderId, amount });
} catch (err) {
  if (err.code === 11000) return await Payment.findOne({ idempotencyKey: key }); // replay
  throw err;
}
```

The pattern generalizes: derive a stable key from the operation (the client-supplied `Idempotency-Key` header, the webhook event id, the job id), enforce it with a unique index, and return the stored result on a duplicate rather than doing the work again. Store the *outcome*, not just the marker, so a replay returns the same response the first call did.

For distributed workflows across services, transactions won't help — use a saga with compensating actions plus these idempotency keys, so each step can be safely retried and each compensating action can run more than once.

## Security specifics

**Operator injection is the Mongo-specific injection class**, and it is trivially exploitable in login handlers:

```js
// Broken — POST { "email": {"$ne": null}, "password": {"$ne": null} } logs in as the first user
const user = await User.findOne({ email: req.body.email });
```

The fix is not a sanitizer library — it is validating input into typed values before it reaches the query. A zod schema with `z.string().email()` makes operator injection structurally impossible. If you also want defense in depth, reject request bodies containing keys starting with `$` or containing `.`.

Note that the popular sanitize middlewares that mutate `req.query` break under Express 5 because `req.query` is now a getter. Validate into a new object instead.

Other items:
- Never interpolate user input into `$where`, `$expr` with `$function`, or `$regex` (a user-supplied regex is a ReDoS).
- For `$regex` search, escape the input and anchor it; better, use a text or Atlas Search index.
- Restrict the DB user's privileges — the app should not connect as an admin/root user with `dbAdmin` rights.
- Never expose raw `_id` in a URL if enumerability matters — ObjectIds encode a timestamp and a counter, so they're guessable enough to enumerate. Use a separate opaque id when the resource is sensitive.
