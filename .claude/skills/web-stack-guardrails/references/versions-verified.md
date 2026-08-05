# Verified Versions

```
verified_at: 2026-08-04
```

**This file is the only place version numbers live.** It goes stale faster than everything else in the skill, so it's isolated: updating it never requires touching a rule. If `verified_at` is more than a few months old, treat the table as a hint and check `package.json` and the vendor docs instead of trusting it.

**[MUST]** The project's actual `package.json` always wins over this table. Read it first.

## Runtime and frameworks

| Package | Current | Notes |
|---|---|---|
| Node.js | 24 LTS (Krypton), 26 Current | Node 20 EOL since April 2026. Node 26 enables Temporal by default. From Node 27 (Oct 2026): one major per year, every release becomes LTS. Corepack unbundled from v25. |
| Express | 5.x | Default in NestJS 11. Auto-catches rejected promises. `path-to-regexp` v8 route syntax. `req.query` is read-only. |
| Mongoose | 9.x (8.x maintenance) | v9 removed `next()` from pre-middleware and tightened TS query filter types. |
| NestJS | 11.x | Express 5 by default. `Reflector.getAllAndOverride` returns `T \| undefined`. |
| React | 19.2.x | Compiler 1.0 stable since Oct 2025 — replaces most manual memoization. |
| Next.js | 16.2.x | Turbopack default. Next 15 is Maintenance LTS until Oct 2026; 14 and below are EOL and unpatched. |
| Tailwind | 4.x | CSS-first config via `@theme`; no `tailwind.config.js` required. |
| Biome | 2.x | `biome check --write` locally, `biome ci` in CI. |
| ESLint | 9.x | Flat config only. `.eslintrc.*` is legacy. |
| BullMQ | 5.x / 6.x | v6 exists; check which. A PostgreSQL backend is now an option alongside Redis. |

## Version-sensitive APIs that changed recently

These are the ones models reproduce in their older form. Each is a runtime failure, not a style issue.

| Since | Old | New |
|---|---|---|
| Next 16 | `middleware.ts` | `proxy.ts` |
| Next 16 | `<Image priority>` | `<Image preload>` — but `fetchPriority="high"` is usually the right tool |
| Next 16 | `revalidateTag(tag)` | `revalidateTag(tag, profile)`, or `updateTag(tag)` for read-your-writes |
| Next 16 | implicit image qualities | `images.qualities` is required |
| Next 15 | sync `params`, `searchParams`, `cookies()`, `headers()` | all async — must be awaited |
| React 19 | `forwardRef`, `propTypes`, `defaultProps` on function components, `<Context.Provider>`, `useFormState` | `ref` as a prop, TypeScript, default params, `<Context>`, `useActionState` |
| Mongoose 9 | `pre('save', function (next) {...})` | no `next` param — return or throw |
| Mongoose 8 | `findOneAndRemove`, `rawResult` | `findOneAndDelete`, `includeResultMetadata` |
| Mongoose 7 | callbacks everywhere | promises only |
| Express 5 | `app.del`, `res.send(status, body)`, `req.param(name)`, `'*'` routes | `app.delete`, `res.status().send()`, explicit sources, `'/*splat'` |
| Node 25 | bundled `corepack` | install separately |

## How to re-verify

Cheap checks, in order:

```bash
npm view <pkg> version              # latest published
npx npm-check-updates               # what this project is behind on
node -p "process.versions.node"     # what's actually running
```

Then the vendor's own migration guide for anything with a major bump — not a blog post, not this file.
