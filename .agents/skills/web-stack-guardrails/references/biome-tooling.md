# Packages, Formatting & Tooling

## Contents
- [Before adding a dependency](#before-adding-a-dependency)
- [Deprecated and replaced packages](#deprecated-and-replaced-packages)
- [Dependency hygiene](#dependency-hygiene)
- [Package manager](#package-manager)
- [Modules: CJS vs ESM](#modules-cjs-vs-esm)
- [Lint and format](#lint-and-format)
- [Git and commits](#git-and-commits)
- [Scripts](#scripts)
- [Docker](#docker)
- [Environment and CI](#environment-and-ci)

---

## Before adding a dependency

Ask, in order:

1. **Does the platform already do this?** `fetch`, `crypto.randomUUID`, `structuredClone`, `Intl.*`, `URL`, `AbortController`, `node:test`, `Array.prototype.at/flat`, `Object.groupBy` / `Map.groupBy` (note: there is no `Array.prototype.groupBy` — that proposal was moved to the static methods), `Temporal` (Node 26+). A huge fraction of small utility packages are now redundant.
2. **Is it already in the project?** Adding `axios` to a codebase that uses `fetch`, or `dayjs` to one using `date-fns`, doubles the bundle and splits conventions.
3. **Can it be twenty lines of local code?** A dependency for `isEven`, `slugify`, or `capitalize` is a supply-chain risk and a maintenance dependency for something you could own.
4. **Is it maintained?** Last publish date, open issue count, number of maintainers, weekly downloads. A package last published in 2019 in your auth path is a liability.
5. **What does it pull in?** Check the transitive tree. A 4KB package with 40 dependencies isn't 4KB.
6. **Is the name a typo of a popular package?** Typosquatting is an active attack. Copy the name from the docs, don't type it from memory.

Conversely, **don't hand-roll** auth, crypto, password hashing, date-timezone math, PDF parsing, or HTML sanitization. Those are the places to use a maintained library.

## Deprecated and replaced packages

| Stop using | Use |
|---|---|
| `request`, `request-promise` | native `fetch`, `undici`, or `axios` if interceptors are needed |
| `moment`, `moment-timezone` | `date-fns`, `dayjs`, `luxon`, or `Temporal` on Node 26+ |
| `body-parser` (standalone) | `express.json()` / `express.urlencoded()` |
| `csurf` | maintained CSRF alternatives, or the framework's built-in |
| `faker` | `@faker-js/faker` (the original was sabotaged by its author) |
| `node-sass` | `sass` (dart-sass) — node-sass is EOL |
| `xss-clean`, older `express-mongo-sanitize` | schema validation (zod/joi); both are unmaintained and break under Express 5's read-only `req.query` |
| `crypto-js` | `node:crypto`, or WebCrypto in the browser |
| `bcrypt-nodejs` | `bcrypt` or `argon2` |
| `left-pad`-class micro-packages | `String.prototype.padStart` |
| `uuid` for v4 only | `crypto.randomUUID()` |
| `dotenv` in production | the platform's env/secret manager; `dotenv` for local dev only |
| `nodemon` for new projects | `node --watch` |
| `ts-node` for running TS | `tsx`, or Node's native type stripping on recent versions |
| CRA (`create-react-app`) | Vite, or Next.js |
| `enzyme` | React Testing Library |
| `lodash` (whole-package import) | native methods, or `lodash-es` with named imports |
| `.eslintrc.*` + `eslint-plugin-prettier` | flat `eslint.config.js`; run Prettier separately |
| `husky` v4 config style | husky v9+ (`.husky/` shell scripts) |

Also: **`lodash.merge` and similar deep-merge helpers on user input are a prototype-pollution vector.** If you must merge untrusted objects, strip `__proto__`/`constructor`/`prototype` first.

## Dependency hygiene

- **Commit the lockfile.** Always. A repo without one does not build the same twice.
- **One lockfile.** `package-lock.json` and `yarn.lock` in the same repo means two people are getting different trees.
- Types and build tools go in `devDependencies`; anything imported at runtime goes in `dependencies`. Getting this backwards breaks production installs with `--production`.
- Don't use `*` or `latest` as a version. Caret ranges are fine for most things; pin exact for security-critical and for anything that has burned you.
- Run `npm audit` in CI. Fix or explicitly document what you're accepting.
- Use Renovate or Dependabot for scheduled upgrades rather than a heroic annual bump of everything at once.
- Delete unused dependencies. `depcheck` was archived in 2025; use `knip` (`pnpm dlx knip`), which also finds unused files and exports and handles workspaces properly. Unused deps are install time, audit noise, and attack surface.
- Bundle size matters on the frontend: check what a package costs before adding it, prefer tree-shakeable ESM builds, and import named exports rather than the default namespace.

## Package manager

Pick one per project and enforce it. `pnpm` is the strongest default now (fast, strict about phantom dependencies, disk-efficient); npm is fine and universal; yarn (berry) is fine if the team already uses it.

- Declare it with an **exact version**, not a range — corepack requires a resolved version and will reject `pnpm@9.x`: `"packageManager": "pnpm@10.15.0"`. Pin the version the project actually uses.
- **[CONTEXTUAL] Corepack is no longer bundled with Node from v25 onward.** On Node 24 LTS it ships with Node but still needs `corepack enable`; on 25+ it must be installed separately (`npm i -g corepack`). CI images and Dockerfiles that assume `corepack` exists will break on the newer runtime — install it explicitly, or drop corepack and install the package manager directly.
- `npm ci` / `pnpm install --frozen-lockfile` in CI, never plain `install`.
- `--ignore-scripts` in CI where feasible — postinstall scripts run arbitrary code.
- Don't install anything globally in a Dockerfile.

## Modules: CJS vs ESM

Decide once, at the top of the project, and be consistent. Mixed `require` and `import` in the same codebase produces confusing failures.

- ESM: `"type": "module"` in `package.json`, `import`/`export`, **file extensions required** in relative imports (`./foo.js`, even from TypeScript source), no `__dirname`/`__filename` (use `import.meta.dirname` on modern Node), no `require` (use `createRequire` if you must).
- Top-level `await` works in ESM only.
- A CJS-only dependency can be imported from ESM but not always with named exports; an ESM-only dependency cannot be `require`d.
- TypeScript: `module`/`moduleResolution` must match what you actually emit. `"nodenext"` is the honest setting for Node projects.

## Lint and format

**Determine which toolchain the project uses before writing config.** Biome and ESLint+Prettier are alternatives, not layers — generating an `eslint.config.js` for a Biome project (or vice versa) creates two sources of truth that disagree, and CI fails on formatting nobody can reproduce locally.

Check, in order: `biome.json`/`biome.jsonc` → Biome. `eslint.config.js`/`.eslintrc.*` → ESLint. Both present → ask which one wins before touching either.

### Biome

One binary that does formatting, linting, and import sorting. Fast enough that it can run on every save and in a pre-commit hook without anyone noticing.

**[MUST] Know which command does what:**

| Command | Does |
|---|---|
| `biome format --write` | formatting only |
| `biome lint --write` | lint + safe fixes only |
| `biome check --write` | format + lint + organize imports — **this is the one to run** |
| `biome ci` | check with no writes, non-zero exit on any diff — **this is the CI command** |

`biome check` without `--write` only reports and exits non-zero — it does not modify files. Use `biome ci` in the pipeline anyway: it's the mode designed for it, it never writes, and it emits CI-native diagnostics (GitHub annotations, JUnit). What you must not do is run `biome check --write` in CI, which "fixes" files in the runner that nobody will ever see committed.

`--write --unsafe` applies fixes Biome flags as potentially behavior-changing. Never in CI, and review the diff when you do run it.

**[SHOULD] A `biome.json` that covers the real cases:**

```jsonc
{
  "$schema": "https://biomejs.dev/schemas/2.0.0/schema.json",
  "vcs": { "enabled": true, "clientKind": "git", "useIgnoreFile": true },
  "files": { "includes": ["**", "!**/dist", "!**/.next", "!**/coverage"] },
  "formatter": { "indentStyle": "space", "indentWidth": 2, "lineWidth": 100 },
  "linter": {
    "enabled": true,
    "rules": {
      "recommended": true,
      "suspicious": { "noExplicitAny": "error" },
      "correctness": { "noUnusedImports": "error", "useExhaustiveDependencies": "warn" },
      "style": { "noNonNullAssertion": "warn" }
    }
  },
  "javascript": { "formatter": { "quoteStyle": "single", "semicolons": "always" } },
  "assist": { "actions": { "source": { "organizeImports": "on" } } },
  "overrides": [
    { "includes": ["**/*.test.ts"], "linter": { "rules": { "suspicious": { "noExplicitAny": "off" } } } },
    { "includes": ["src/generated/**", "**/*.gen.ts"], "linter": { "enabled": false }, "formatter": { "enabled": false } }
  ]
}
```

Notes on the parts people get wrong:

- **`vcs.useIgnoreFile`** makes Biome respect `.gitignore` instead of maintaining a second ignore list that drifts.
- **Generated files** — Prisma output, GraphQL codegen, protobuf, migration files — need an `overrides` entry disabling both linter and formatter. Otherwise every codegen run produces a formatting diff.
- **Import organizing is an "assist" action**, separate from the linter. It only runs via `check` (or an editor action), not via `lint`.
- **Tailwind class sorting** is available through the `useSortedClasses` rule (nursery), and it needs `functions`/`attributes` configured if you use `cn()`, `clsx`, or `cva`, or it won't sort classes inside those calls. It is marked unsafe-fixable, so it applies with `--unsafe`, not on a normal `check --write`.
- **Migrating from ESLint/Prettier:** `biome migrate eslint --write` and `biome migrate prettier --write` translate the existing config rather than starting from scratch.

**[CONTEXTUAL] When Biome is not enough on its own.** Biome's rule coverage is broad but not complete, and it does not do full type-aware linting the way `typescript-eslint` does with a type checker. Cases where keeping ESLint alongside (or instead) is justified:

- Type-aware rules you actually rely on — `no-floating-promises` is the big one, since a missing `await` is a real bug class and catching it needs type information.
- Framework plugin ecosystems: `eslint-plugin-jsx-a11y`, `eslint-config-next`, `eslint-plugin-security`, framework-specific rulesets.
- A niche custom rule the team wrote.

If you do run both, **draw a hard line**: Biome owns formatting and the fast lint pass; ESLint runs with `eslint-config-prettier`-equivalent stylistic rules off and only contributes the rules Biome can't. Two formatters is a guaranteed loop.

**[SHOULD] Wiring:**
- Editor: the Biome extension as the default formatter, format-on-save, and organize-imports-on-save.
- Pre-commit: `lint-staged` running `biome check --write --no-errors-on-unmatched` on staged files. Fast enough not to be disabled by an annoyed team.
- CI: `biome ci .` as its own step, before tests, so a formatting failure is obvious rather than buried.
- `.editorconfig` is still worth having for editors and tools outside Biome; Biome can read it (`formatter.useEditorconfig`).

### ESLint + Prettier

Only when the project is already on it, or a Biome gap above forces it.

**Prettier formats, ESLint finds bugs.** Don't run Prettier through ESLint (`eslint-plugin-prettier`) — it's slow and conflates two jobs. Use `eslint-config-prettier` to switch off conflicting stylistic rules, and run `prettier --write` separately.

**Prettier formats, ESLint finds bugs.** Don't run Prettier through ESLint (`eslint-plugin-prettier`) — it's slow and conflates two jobs. Use `eslint-config-prettier` to turn off stylistic rules that would conflict, and run `prettier --write` separately.

- ESLint 9 uses **flat config** (`eslint.config.js`). `.eslintrc.json` is legacy — don't generate it for a new project.
- `typescript-eslint` with type-aware rules for TS projects.
- Useful rule categories beyond defaults: unused imports, import ordering, no floating promises (`@typescript-eslint/no-floating-promises` catches missing `await`, which is a genuine bug class), `react-hooks/exhaustive-deps`, `jsx-a11y` for accessibility, `eslint-plugin-security` for the obvious footguns.
- `.editorconfig` so editors agree on indentation and line endings regardless of who's using what.
- `.gitattributes` with `* text=eol=lf` avoids the CRLF/LF diff churn on mixed Windows/Linux teams.
- Enforce at commit time with husky + lint-staged, so the formatter only touches staged files. Formatting the whole repo in one commit destroys `git blame` — do it once, in its own commit, and add it to `.git-blame-ignore-revs`.
- Run lint and typecheck in CI. A rule nobody enforces isn't a rule.
- Never disable a rule inline without a reason comment.

## Git and commits

- `.gitignore` covering `node_modules`, `.env*` (except `.env.example`), `dist`, `build`, `coverage`, `.DS_Store`, and editor folders — from the first commit, before anything sensitive lands in history.
- Conventional Commits (`feat:`, `fix:`, `chore:`, `refactor:`) if the project uses changelog automation; consistency matters more than the specific format.
- Small, focused commits. A commit message should explain *why*, since the diff already shows what.
- Never commit secrets, build output, or `node_modules`. If a secret lands, rotate it — removing the commit doesn't help, it's already been fetched.

## Scripts

Keep `package.json` scripts predictable across projects: `dev`, `build`, `start`, `test`, `lint`, `format`, `typecheck`, `migrate`, `seed`.

- `start` runs the built output; `dev` runs with watch. Confusing the two is why production sometimes runs the dev server.
- Cross-platform: avoid shell-specific syntax (`&&` is fine, `export FOO=bar` is not on Windows — use `cross-env`).
- Long inline scripts belong in a `scripts/` file, not a 200-character `package.json` line.

## Docker

- Multi-stage build: install and build in one stage, copy only the artifacts and production dependencies into a slim runtime image.
- Order layers by change frequency — copy `package.json` + lockfile and install *before* copying source, so a code change doesn't reinstall dependencies.
- `npm ci --omit=dev` in the final stage.
- **Base image, in order of preference:** `node:*-slim` (Debian) as the default — it avoids the musl issues Alpine has with native modules like `bcrypt`, `sharp`, and `canvas`, and with DNS resolution. Alpine only after verifying every native dependency builds and runs. Distroless when shell access and debugging tools are genuinely not needed. Don't ship a full build toolchain to production either way. (Full detail in `deployment.md`.)
- **Run as a non-root user.** The default is root, and that's how a container escape becomes a host compromise.
- Never `COPY .env` or bake secrets into an image — image layers are readable by anyone who can pull it. Use runtime env or a secret mount.
- `.dockerignore` with `node_modules`, `.git`, `.env` — otherwise the build context is huge and secrets leak into layers.
- A `HEALTHCHECK`, and handle `SIGTERM` in the app (see graceful shutdown) or the orchestrator kills in-flight requests.
- Pin base image tags to a digest or at least a minor version; `node:latest` changes under you.

## Environment and CI

- One `.env.example` listing every variable with a comment, no values.
- Validate the environment at boot with a schema. Missing config should crash at startup, not at the first request that needs it.
- Different values per environment, never a production secret in a dev `.env`.
- CI should run: install (frozen lockfile) → typecheck → lint → test → build. Failing any of them blocks merge, or none of it matters.
- Cache the dependency store between runs, not `node_modules` itself.
- Build once, deploy the same artifact to staging and production — rebuilding per environment means you didn't test what you shipped.
