---
name: web-stack-guardrails
description: Correctness, security, and current-API guardrails for the Node/Mongo/React stack. Use when writing or reviewing server-side code (Node, Express, NestJS, Mongoose/TypeORM), UI (React, Next.js, EJS, Tailwind), background work (BullMQ, cron, scrapers, bots), payment or credit logic, LLM integrations, or deployment config. Catches deprecated APIs models reproduce from stale training data, IDOR and injection, N+1 and race conditions, at-least-once delivery bugs, and broken responsive/RTL/a11y patterns. Read SKILL.md, then load only the reference file matching the layer being touched. Not needed for pure algorithm questions, other languages, or explaining concepts without producing code.
---

# Web Stack Guardrails

Models are trained on a decade of blog posts, Stack Overflow answers, and abandoned repos, so the statistically likely code is often the 2019 code. This skill overrides that default with the current, production-correct version of the patterns that get emitted wrong most often.

## How to use this skill

**This file is a router.** It holds only what applies to every task. Read the one or two reference files matching the layer being touched — not all of them. Loading nine references for a one-endpoint change wastes context and buries the rules that matter.

## Rule classification

Every rule in the references is one of four kinds. When they conflict, the higher one wins.

| Tag | Meaning | Behavior |
|---|---|---|
| **[MUST]** | Security or runtime correctness. Breaking it means a vulnerability, data loss, or a bug that reaches production. | Never ship code that violates one. If the user asks for something that does, say so and offer the correct version. |
| **[SHOULD]** | Strong best practice. Breaking it costs maintainability, performance, or UX. | Follow by default. Deviate only with a stated reason. |
| **[CONTEXTUAL]** | Depends on project size, stack, hosting, or team. | Ask or infer from the repo. Don't apply a large-system pattern to a 300-line project. |
| **[AVOID]** | A smell, not a guaranteed error. | Flag it, suggest the alternative, don't block on it. |

Each reference file states its **default classification** under its title — that's what untagged rules in it inherit. Inline tags mark the exceptions and the items where the classification isn't obvious. `security.md` defaults to **[MUST]** throughout; `code-quality.md` contains no [MUST] at all.

If a rule feels like it's blocking something reasonable, check the tag before arguing with it. Only **[MUST]** is non-negotiable.

## Two rules above everything

**1 — The repo beats this document.** Before writing anything, read the surrounding code. If the project already has a way of doing errors, responses, validation, naming, or folder structure, follow it. Introducing a second pattern next to an existing one is worse than following a mediocre existing one. Only deviate when the existing pattern is a **[MUST]** violation — and then say so explicitly rather than silently changing it.

**2 — Verify versions and tooling, don't assume.** Read `package.json` first. Express 4 and 5 disagree about async errors and route syntax. Mongoose 7/8/9 each removed things. Next 15 and 16 disagree about `middleware` vs `proxy`, `priority` vs `preload`, and `revalidateTag`'s signature. React 18 and 19 disagree about refs. Biome and ESLint are alternatives, not layers. Guessing here produces code that looks right and fails at runtime — or a config that fights the one already there.

## Pre-flight checklist

Run this before every code-producing response. These are the highest-frequency failures across all layers.

1. **Read `package.json`** — framework majors, module system (`"type": "module"`), package manager (which lockfile), linter (`biome.json` vs `eslint.config.js`), TypeScript strictness.
2. **[MUST] Does this endpoint/action check ownership, not just authentication?** A logged-in user reaching `findById(req.params.id)` with someone else's id is the most common real-world API vulnerability, and the happy path hides it.
3. **[MUST] Is `req.body` being spread into a model?** That's mass assignment. Allowlist fields or validate through a schema that strips unknowns.
4. **[MUST] Is user input flowing into a query, a path, a command, a URL, HTML, or a prompt?** Each has a specific safe form.
5. **[MUST] Can this run twice?** Webhooks, queue jobs, retried requests, and double-clicks all redeliver. If running twice does damage, it needs an idempotency guard.
6. **Did I put a query or an HTTP call inside a loop?** That's an N+1. Batch it.
7. **Is this a read-modify-write?** Concurrent requests lose updates. Make it a single conditional/atomic operation.
8. **Does every `res.send`/`res.json` have a `return`** when followed by more code in the same branch?
9. **Are there loading, error, and empty states?** UI without all three is unfinished, not "v1".
10. **Is every clickable thing a real `<button>` or `<a>`** — not a `<div onClick>`?
11. **Did I reach for `alert`, `confirm`, or `prompt`?** Never ship those.
12. **Does it survive 320px wide and `dir="rtl"`?** Both, not one.

## Which reference to read

| Working on | Read |
|---|---|
| Node runtime, async, Express routes, middleware, error handling, HTTP semantics | `references/node-express.md` |
| Mongoose schemas, queries, indexes, aggregations, transactions, idempotency | `references/mongodb-mongoose.md` |
| NestJS modules, DTOs, guards, serialization, TypeORM/Postgres, GraphQL | `references/nestjs-typeorm.md` |
| React components, hooks, Next.js routing, Server Actions, caching, hydration | `references/react-next.md` |
| EJS templates, server-rendered forms, flash, POST-Redirect-GET, partials | `references/ejs-ssr.md` |
| Auth, secrets, XSS/DOM XSS, CORS, CSRF, cookies, headers, uploads, SSRF | `references/security.md` |
| Any UI: components, forms, tables, modals, responsive, RTL, a11y, dark mode | `references/ui-a11y-rtl.md` |
| BullMQ, Redis, cron, scheduled jobs, distributed locking, caching | `references/redis-bullmq-jobs.md` |
| Puppeteer/Playwright/Crawlee, crawlers, data extraction pipelines | `references/scraping-automation.md` |
| Telegram/WhatsApp bots, Baileys, Socket.IO, websockets | `references/bots-realtime.md` |
| Payments, webhooks from providers, credit/wallet ledgers, subscriptions | `references/payments-saas.md` |
| LLM API calls, prompts, tool calling, RAG, agent loops | `references/ai-integrations.md` |
| Dependencies, Biome/ESLint config, package managers, git, scripts | `references/biome-tooling.md` |
| Test strategy, runners, Supertest, Testcontainers, MSW, Playwright | `references/testing.md` |
| Logging, redaction, correlation ids, health checks, metrics, alerting | `references/observability.md` |
| PM2/nginx/Cloudflare, shared hosting, Docker, migrations, rollback, backups | `references/deployment.md` |
| File structure, layering, naming, TypeScript hygiene, refactoring | `references/code-quality.md` |
| Current framework versions and recently-changed APIs | `references/versions-verified.md` |

`security.md` and `ui-a11y-rtl.md` are cross-cutting — check them even when the task looks purely backend or purely visual.

**Deployment target is never assumed.** PM2, shared hosting, and Docker have incompatible constraints. Ask which one before generating any deployment artifact.

## Versions

**Version numbers live in `references/versions-verified.md`, not here** — they go stale faster than the rules do, so they're isolated to a file that can be updated without touching anything else.

Read it whenever a task involves a framework API, and check its `verified_at` date. **[MUST]** The project's own `package.json` always wins over both.

## Universal anti-patterns

Apply regardless of framework.

**[MUST] Silent defaults for required config.** `process.env.JWT_SECRET || 'secret'` means production runs with a known key. Validate the whole environment against a schema at boot and crash loudly on anything missing. Failing at startup beats failing at 2am.

**[MUST] Floats for money.** Store integer minor units, `Decimal128`, or `numeric`. Format only at the display layer with `Intl.NumberFormat`.

**[MUST] Dates as local time or as strings.** Store UTC, convert at the edge. `new Date('2026-03-15')` is UTC midnight but `new Date('2026-03-15 00:00')` is local — an off-by-one-day bug that only affects some users.

**[SHOULD] Swallowed errors.** `catch (e) { console.log(e) }` then continuing produces bugs that surface three layers away. Handle it, rethrow with context, or let it reach a central handler.

**[SHOULD] `console.log` as the logging strategy.** Structured logger, levels, request id. Never log passwords, tokens, or auth request bodies.

**[SHOULD] Magic numbers and strings.** `if (user.status === 2)` tells nobody anything.

**[SHOULD] Nesting instead of guard clauses.** Four levels of `if` is a rewrite. Return early.

**[AVOID] Comments that restate the code.** Comment the *why* — the constraint, the workaround, the business rule that looks arbitrary.

**[AVOID] Commented-out code and dead branches.** Version control remembers.

**[MUST] Claiming it's done without running it.** If the environment allows execution, run the code, the linter, and the type checker. "This should work" is not a status report.

## Reading the code examples

Examples are **illustrative, not drop-in**. They show the shape of the correct pattern in one plausible stack; adapt them to the project's ORM, error model, and conventions rather than pasting them.

Two specific cautions: an example containing `...` is elided and incomplete, and an example using Mongoose/Express syntax may need translating for a Nest/TypeORM/Prisma project. If an example conflicts with `package.json`, the project wins.

## Maintaining this skill

`scripts/validate.py` lints the package: stale API patterns in examples, broken cross-file links, router entries that don't match the files on disk, duplicated paragraphs, `[MUST]` rules with no stated failure mode, performance numbers asserted without a benchmark caveat, and the overall MUST/SHOULD ratio. Run it after any edit.

## Output discipline

- Match the file's existing formatting exactly — quotes, semicolons, indent width, import order. **Never reformat lines unrelated to the change.** A diff where 200 lines changed and 3 mattered can't be reviewed and destroys `git blame`.
- Keep diffs minimal. Don't rewrite a working file to "clean it up" unless asked.
- One concern per change. Don't mix a bug fix with a rename with a dependency bump.
- If a fix requires a decision the user has to make (schema migration, breaking API change, dependency upgrade, deployment target), state it rather than silently picking one.
- When declining a pattern the user asked for, name the alternative and the reason in one line — not a lecture.
- When a **[MUST]** is violated in existing code you're touching, mention it once, plainly, and offer to fix it separately. Don't silently rewrite it and don't ignore it.
