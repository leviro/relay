# Code Quality & Architecture

**Default classification: [SHOULD]**. Nothing in this file is [MUST] — it's maintainability, not correctness. Weigh it against project size.

## Contents
- [Why generated code turns to spaghetti](#why-generated-code-turns-to-spaghetti)
- [Layering](#layering)
- [Function and file size](#function-and-file-size)
- [Naming](#naming)
- [Control flow](#control-flow)
- [Duplication and abstraction](#duplication-and-abstraction)
- [TypeScript](#typescript)
- [Errors as a design concern](#errors-as-a-design-concern)
- [Comments and documentation](#comments-and-documentation)
- [Testing](#testing)
- [Refactoring rules](#refactoring-rules)

---

## Why generated code turns to spaghetti

Not because any single response is bad — because each response optimizes locally. A model asked for "an endpoint that does X" produces a self-contained handler with the query, the validation, the business rule, and the response shaping in one place. That's the right answer for one endpoint and the wrong answer forty times in a row, and by then the same date-formatting logic exists in six files with three different behaviours.

The counter-discipline is: **before adding anything, look for where this already exists.** If there's a `services/` folder, the logic goes there. If there's a `formatCurrency` util, use it rather than writing `toFixed(2)` inline. If the project validates with zod, don't introduce joi in one file.

The second failure is **the frozen structure**: a project that was `routes/` + `models/` at 10 files is still `routes/` + `models/` at 200, with 800-line controllers. Structure has to be revisited, and the signal is when a file needs to be scrolled to be understood.

## Layering

The dependency direction should be one-way:

```
HTTP layer (routes, controllers, resolvers)
      ↓ depends on
Application layer (services, use-cases)
      ↓ depends on
Data layer (repositories, models)
```

Rules that keep it honest:

- **`req`/`res` never go below the controller.** A service that takes `req` can't be called from a cron job, a queue worker, a CLI, or a test.
- The controller's job is: parse and validate input → call one service method → map the result to a response. If a controller has an `if` about business rules, it's in the wrong layer.
- The data layer returns data, not HTTP status codes.
- Cross-cutting concerns (logging, auth, tracing) go in middleware/interceptors, not repeated in every handler.
- A service calling another service is fine. A service reaching into another module's repository is not — that's how you get two sources of truth for the same entity.

For larger projects, organize by **feature** rather than by technical type. `features/booking/{controller,service,repository,dto,tests}` groups things that change together; `controllers/`, `services/`, `models/` scatters one feature across five folders and every change touches all of them. Below ~15 files either works; above that, feature folders win clearly.

## Function and file size

Not hard rules, but reliable smells:

- A function over ~50 lines is doing more than one thing.
- A function with more than 3–4 parameters wants an options object.
- A file over ~300 lines should be questioned; over 500 it's almost certainly several modules.
- A function with a boolean parameter that switches behaviour (`save(data, true)`) should be two functions.
- More than 2 levels of nesting is a signal to extract or invert.
- A class with 15 methods is probably several classes.

The real test: can you describe what the function does in one sentence without "and"?

## Naming

- Booleans read as assertions: `isActive`, `hasPermission`, `canEdit`, `shouldRetry`. Not `active`, `flag`, `check`.
- Functions are verb phrases: `calculateTotal`, `fetchUser`, `validateBooking`. `handleData` and `processItem` describe nothing.
- Avoid abbreviations except universally understood ones (`id`, `url`, `db`). `usrMgr`, `calcTtl`, `tmp2` cost more to read than they save to type.
- Be consistent across the codebase: pick `get`/`fetch`/`load` for the same operation and stick to it. Three names for the same concept is how a codebase becomes unsearchable.
- Same casing convention throughout: `camelCase` for JS variables and functions, `PascalCase` for classes/components/types, `SCREAMING_SNAKE` for constants, and one convention for filenames (`kebab-case` is the common choice). Mixing `userService.js` and `booking-service.js` in one folder is a small thing that signals a bigger one.
- Names should say *what*, not *how*: `activeUsers` not `usersFilteredByStatusArray`.
- Plural for collections, singular for items. `user.forEach` is a lie.

## Control flow

**Guard clauses over nesting:**

```js
// Before
function process(order) {
  if (order) {
    if (order.items.length > 0) {
      if (order.status === 'pending') {
        // the actual work, four levels deep
      }
    }
  }
}

// After
function process(order) {
  if (!order) throw new NotFoundError('Order');
  if (!order.items.length) throw new ValidationError('Order has no items');
  if (order.status !== 'pending') throw new ConflictError('Order is not pending');
  // the actual work, at the top level
}
```

Other habits: no `else` after a `return`; use `?.` and `??` instead of chained `&&` (but know that `??` and `||` differ on `0` and `''` — `||` treating `0` as missing is a real bug source); avoid negated conditions with negated names (`if (!isNotReady)`); prefer a lookup object or `switch` over an `if`/`else if` chain of six branches; and never rely on implicit type coercion (`==`, truthiness on numbers) where explicit checks read clearly.

## Duplication and abstraction

Both directions are failure modes.

**Duplication:** the same validation, the same date formatting, the same "check if the user owns this" in eight places. When one of them gets fixed and the others don't, behaviour diverges. Extract on the third occurrence.

**Premature abstraction:** a `BaseRepository<T>` with a strategy pattern and a factory, serving one implementation. An abstraction built before the second use case is guesswork, and the wrong abstraction is more expensive to remove than duplication is to consolidate. Wait for the pattern to actually appear.

The rule of thumb: **duplicate twice, abstract on the third** — and only if the three cases are genuinely the same thing, not three things that currently look alike.

Related: don't build configuration for requirements nobody has. An options object with 12 flags, of which 2 are ever used, is a maintenance liability.

## TypeScript

- `strict: true`. Without it, TypeScript is mostly decorative. Also enable `noUncheckedIndexedAccess` — `arr[0]` being typed as `T` rather than `T | undefined` is a silent source of runtime errors.
- **`any` defeats the entire point.** `unknown` plus a type guard is the honest version when the type genuinely isn't known.
- `as` assertions are lies to the compiler. Each one is a place where runtime can disagree with the types. `as any` twice in a row (`as unknown as X`) is a red flag.
- `@ts-ignore` → at minimum `@ts-expect-error` with a comment, which fails the build once the underlying issue is fixed.
- **Validate at the boundary.** Data from an HTTP request, a database, `JSON.parse`, or a third-party API is `unknown` at runtime regardless of what the interface says. Parse it with zod/valibot at the edge, and everything inside is genuinely typed.
- Prefer type inference over annotating everything; annotate function signatures and exported values, let locals infer.
- Discriminated unions over optional-field soup: `{ status: 'success', data } | { status: 'error', error }` beats `{ data?, error?, loading? }` where three impossible states are representable.
- Derive types rather than duplicating them: `type User = z.infer<typeof userSchema>`, `Pick`, `Omit`, `ReturnType`.
- `enum` in TypeScript has runtime and interop quirks; a `const` object with `as const` plus a derived union type is usually cleaner.
- Don't type third-party responses as `any` because it's faster — that's exactly the boundary where types matter most.

## Errors as a design concern

- Throw error *objects*, never strings. `throw 'not found'` loses the stack.
- Build a small error taxonomy with a status code and a machine-readable code, and let the framework's central handler do the mapping. Scattering `res.status(400).json({ message })` through the codebase means the error shape drifts endpoint by endpoint.
- Distinguish **operational** errors (expected: not found, validation, upstream down) from **programmer** errors (a bug). The first are handled; the second should crash loudly in dev and be alerted on in prod.
- Preserve the cause: `new AppError('Failed to sync booking', { cause: err })`. Losing the original error is the reason for "we know it failed but not why".
- Never `catch (e) {}`. If an error genuinely is safe to ignore, write the one-line comment explaining why — that comment is usually where you realize it isn't safe.
- Retry only idempotent operations, with backoff and a cap.

## Comments and documentation

Comment the **why**, not the what. `// increment i` is noise; `// Channex sends the ARI payload twice for the same update — dedupe by message id` is the comment that saves someone four hours.

Worth writing: non-obvious business rules, deliberate deviations from the obvious approach, workarounds for third-party bugs (with a link), performance-motivated ugliness, and `TODO`/`FIXME` with an owner or ticket.

Not worth writing: restating the code, commented-out old versions (git has them), changelogs in file headers, and JSDoc that only repeats the TypeScript signature.

A README that says how to run it, what the environment variables are, and how the pieces fit together is worth more than any amount of inline documentation.

## Testing

- Test behaviour through the public interface, not private methods. Tests coupled to implementation break on every refactor and teach the team to distrust the suite.
- Mock at the boundary (HTTP, DB, clock, filesystem), not internal modules. A test where everything is mocked verifies only the mocks.
- Prefer a few integration tests over many shallow unit tests for CRUD-style code — that's where the real bugs are (wiring, serialization, DB constraints).
- Each test independent and order-independent; no shared mutable state between tests.
- Test the edges: empty, one, many, null/undefined, boundary values, concurrent access, and the error paths. The happy path is the one that already works.
- Deterministic: no real network, no real time (`Date.now`), no random values without a seed.
- A failing test's message should identify the problem without opening the file.
- Coverage percentage is a weak signal. Coverage of the error paths and the money paths is the useful one.

## Refactoring rules

When changing existing code:

1. **Don't reformat unrelated lines.** A diff where 200 lines changed and 3 mattered cannot be reviewed, and it destroys `git blame`.
2. **One concern per change.** Don't mix a bug fix with a rename with a dependency bump.
3. Match the file's existing style, even if it isn't your preference. Consistency within a file beats correctness of style.
4. Change behaviour or change structure — not both in one step.
5. If tests exist, run them before and after. If they don't, the refactor is riskier than it looks; consider adding one first.
6. Leave the code better than you found it, in proportion to what you touched — not a rewrite of the module because you were fixing a typo in it.
