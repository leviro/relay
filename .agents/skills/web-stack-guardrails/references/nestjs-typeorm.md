# NestJS, TypeORM & GraphQL

**Default classification: [SHOULD]**, except items marked [MUST] (data loss, authorization, injection) and [CONTEXTUAL].

## Contents
- [NestJS 11 notes](#nestjs-11-notes)
- [Validation and DTOs](#validation-and-dtos)
- [Serialization — the leak nobody notices](#serialization--the-leak-nobody-notices)
- [Layering](#layering)
- [Config](#config)
- [Exceptions](#exceptions)
- [Guards, interceptors, pipes, middleware](#guards-interceptors-pipes-middleware)
- [TypeORM](#typeorm)
- [Postgres specifics](#postgres-specifics)
- [GraphQL](#graphql)

---

## NestJS 11 notes

- **Express 5 is the default platform.** Everything in the Express 5 removals table applies — especially route wildcard syntax (`*` → `/*splat`) if you use raw route strings or a custom adapter.
- `Reflector.getAllAndOverride` now returns `T | undefined`; handle the undefined case rather than asserting.
- `Reflector.getAllAndMerge` returns an object rather than a single-element array for object metadata.
- Node 20+ required.

## Validation and DTOs

Every endpoint that accepts a body or query needs a DTO. Not an interface — a **class** with `class-validator` decorators, because interfaces vanish at runtime and the pipe has nothing to work with.

Register the global pipe with all three options:

```ts
app.useGlobalPipes(new ValidationPipe({
  whitelist: true,             // strip properties with no decorator
  forbidNonWhitelisted: true,  // 400 instead of silently dropping them
  transform: true,             // actually instantiate the DTO class
  transformOptions: { enableImplicitConversion: true },
}));
```

Without `whitelist`, `{ email, password, role: 'admin' }` sails through to your service and into the entity. That is privilege escalation via JSON.

Use `PartialType`, `PickType`, `OmitType` from `@nestjs/mapped-types` (or `@nestjs/swagger` for docs) instead of copy-pasting DTOs — duplicated DTOs drift and the drift is always a validation gap.

Validate nested objects with `@ValidateNested({ each: true })` **plus `@Type(() => Dto)`**; without `@Type` the nested validation silently does nothing.

Never accept the entity type as the request body type. Request shape and persistence shape are different things and coupling them is how `id`, `createdAt`, and `isAdmin` become client-writable.

## Serialization — the leak nobody notices

Returning an entity directly returns *every column*, including `password`, `refreshToken`, `otpSecret`, and internal flags.

```ts
// entity
@Column() @Exclude() password: string;

// bootstrap
app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
```

Two caveats that make this fail silently:
- `ClassSerializerInterceptor` only works on **class instances**. If the service returns a plain object (from `getRawMany`, a `.lean()` query, or a manual map), `@Exclude()` does nothing. Wrap it: `plainToInstance(UserDto, raw, { excludeExtraneousValues: true })`.
- Using `@Res()` to grab the raw Express response **bypasses interceptors entirely** — including serialization, logging, and transform interceptors. Use `@Res({ passthrough: true })` if you only need to set a header or cookie.

The more robust pattern is an explicit response DTO with `@Expose()` on the fields you intend to return. Allowlist beats denylist: a new sensitive column added next year is excluded by default.

## Layering

Nest gives you the structure; the common failure is not using it.

- **Controllers**: route binding, DTO in, response DTO out. No business logic, no repository access, no `if` chains about domain rules.
- **Services**: business logic. A service should be callable from a controller, a cron job, a queue consumer, or a test with no HTTP involved.
- **Repositories / data layer**: queries. Custom repository classes when the queries get non-trivial.
- **Modules**: one per bounded feature, exporting only what other modules genuinely need.

Two specific smells:
- **`forwardRef` everywhere.** Circular dependency between modules is a design signal, not a syntax problem. Extract the shared piece into a third module, or use an event, before reaching for `forwardRef`.
- **`Scope.REQUEST` providers.** They force Nest to instantiate the whole injection subtree per request and can cost an order of magnitude in throughput. Use `AsyncLocalStorage` or `nestjs-cls` for request context instead.

Implement `OnModuleDestroy` to close connections, timers, and queue consumers — otherwise graceful shutdown doesn't actually drain. Call `app.enableShutdownHooks()`.

## Config

Never read `process.env` inside a service. Use `ConfigModule` with `isGlobal: true` and a **validation schema** (Joi or a zod `validate` function) so the app refuses to boot with a missing or malformed variable.

Type it: `configService.get<string>('jwt.secret', { infer: true })` with a typed config factory, so a renamed key is a compile error rather than an `undefined` that becomes the literal string `"undefined"` in a signing key.

## Exceptions

Use the built-in HTTP exceptions (`NotFoundException`, `ForbiddenException`, `ConflictException`) — Nest maps them to status codes correctly. Throwing a bare `Error` produces a 500 with a generic message and hides the real cause.

Add a global exception filter that:
- logs with the request id and the real error,
- maps driver errors (Postgres `23505` unique violation, Mongo `E11000`) to `409`,
- returns a stable error shape `{ code, message, details? }`,
- **strips stack traces and DB messages in production.**

Domain errors thrown from the service layer should not be HTTP exceptions — a service that throws `NotFoundException` can't be reused by a queue worker without dragging HTTP semantics along. Throw domain errors and map them in a filter or at the controller boundary. (This is a judgment call; if the project already throws HTTP exceptions from services consistently, follow that.)

## Guards, interceptors, pipes, middleware

Picking the wrong one is common:

- **Middleware** — runs before route resolution, has no access to the handler or its metadata. Use for request id, raw body capture, low-level concerns.
- **Guards** — authentication and authorization. They see the execution context and route metadata, so this is where `@Roles()` and ownership checks belong.
- **Interceptors** — wrap the handler: transform responses, cache, log timing, apply timeouts.
- **Pipes** — validate and transform individual parameters.
- **Filters** — catch and shape errors.

Auth notes specific to Nest:
- A global `JwtAuthGuard` with an explicit `@Public()` decorator for opt-out is much safer than remembering to add `@UseGuards()` to every controller. The failure mode of forgetting is then "endpoint is locked" rather than "endpoint is open".
- **Role guards are not ownership checks.** `@Roles('user')` says the caller is a user; it says nothing about whether *this* resource is theirs. The ownership check lives in the service, against the resource.
- Add `@nestjs/throttler` globally, with a tighter limit on auth routes.

Enable `app.enableVersioning()` and a global prefix from the start; retrofitting versioning after clients ship is miserable.

## TypeORM

**`synchronize: true` in production will destroy data.** It alters your schema to match entities on boot — dropping columns it thinks are gone. It is fine for a local sandbox and catastrophic anywhere else. Use migrations:

```ts
synchronize: false,
migrationsRun: false,      // run them as a deploy step, not on app boot
migrations: ['dist/migrations/*.js'],
```

Generate migrations (`typeorm migration:generate`) but **read them before committing** — generated migrations frequently include unintended drops or a column rename expressed as drop+add, which loses the data.

Other TypeORM specifics:

- **`eager: true` relations** load on every single query of that entity, forever, including in unrelated code paths. Prefer explicit `relations: []` or query-builder joins.
- **Lazy relations (`Promise<T>`) cause N+1** when accessed in a loop. Join instead.
- `find()` without `select` loads every column of every joined row.
- `findOne({ where: {} })` with an empty object returns the first row — a common accidental "auth bypass by empty filter".
- **Raw SQL must be parameterized.** `query(\`SELECT * FROM users WHERE email = '${email}'\`)` is SQL injection. Use `query('... WHERE email = $1', [email])` or the query builder's `:param` bindings. Note that `orderBy` and column names **cannot** be parameterized — allowlist them against a fixed set if they come from the client, which is exactly how "sort by" query params become injection points.
- Transactions: use `dataSource.transaction()` or a `QueryRunner` with `try/commit/catch rollback/finally release`. A `QueryRunner` that isn't released leaks a connection.
- Every repository call inside a transaction must receive the transactional `manager` — otherwise it runs on a different connection outside the transaction.
- Set a `poolSize` and `statement_timeout`. An unbounded pool plus a slow query takes the database down, not just the app.
- Index foreign keys — Postgres does not create them automatically for FK columns.
- `@CreateDateColumn` / `@UpdateDateColumn` rather than manual timestamps.
- `soft-delete` (`@DeleteDateColumn`) is fine, but then *every* query must respect it — mixing `find` and `createQueryBuilder` where only one filters deleted rows produces inconsistent results.

## Postgres specifics

- `numeric`/`decimal` for money, never `float`/`double precision`.
- **[SHOULD]** `timestamptz` over `timestamp` — the latter silently discards the offset, which is the source of most timezone bugs. **[CONTEXTUAL]** The exception is a genuinely timezone-less value (a business date like an invoice period, a hotel check-in *date*, a birthday) where `date` or a plain `timestamp` is more honest than pinning it to an instant.
- `text` over `varchar(n)` unless the length is a real business constraint; changing the limit later is a migration.
- Prefer real FKs with `ON DELETE` behavior chosen deliberately rather than application-side cleanup.
- Arrays and `jsonb` are useful, but a `jsonb` column that everything queries is a schema you're refusing to write. Index `jsonb` with GIN if you do query it.
- `SELECT ... FOR UPDATE` for read-modify-write under concurrency, or an atomic `UPDATE ... SET x = x + 1`.
- Enums as Postgres enum types are painful to alter — a lookup table or a check constraint is often easier to evolve.

## GraphQL

- **N+1 is the default failure.** A list of 50 orders each resolving `user` issues 50 queries. Use DataLoader per request, batching by id.
- **Query depth and complexity limits are mandatory** on a public API — a nested recursive query is a trivial DoS.
- **[SHOULD]** Disable the playground in production. **[CONTEXTUAL]** Introspection is a judgement call: turning it off is security-through-obscurity that doesn't stop a determined attacker (schemas can be inferred), and it breaks legitimate client codegen, gateway federation, and public API docs. Turn it off for an internal/private API; keep it for a public one and rely on authorization, depth limits, and rate limiting — which is where the real protection is.
- **Authorization belongs on field resolvers**, not only at the query root. A user who can't call `users` may still reach a user through `order.user`.
- Don't expose entities as GraphQL object types directly — same leak problem as REST, plus schema coupling.
- Errors: use typed error extensions rather than throwing raw strings; don't leak stack traces through `formatError`.
- Pagination: cursor-based (Relay connections) rather than offset, for the same reason as everywhere else.
- Disable batched queries or cap the batch size, or one HTTP request can carry 1,000 operations.
