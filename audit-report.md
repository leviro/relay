# Code Audit Report — wa-scheduler (Worker + Dashboard scope)

**Date:** 2026-05-29 · **Auditor:** AI Code Audit · **Scope:** Worker process (`src/worker.js`, `src/workers/`, `src/services/whatsapp.js`, `src/queues/`, `src/services/campaign.js`, `src/services/scheduler.js`, `src/services/queue.js`) **and** the admin dashboard (EJS views, `src/controllers/{auth,dashboard,session,campaign,calendar,contacts,templatesMg,audit}Controller.js`, the routes that mount them, and `src/middleware/`). The public REST API (`/api/v1/messages/*`, `/api/v1/templates/*` with `X-API-Key`) is **out of scope** at the user's request, as are hardcoded-credentials findings (project is pre-production). `/api/v1/tokens/*` is in scope because it is the dashboard's admin-only token-management UI — only the JWT-cookie-protected, browser-driven endpoints are reviewed.

## Validation and remediation update — 2026-08-01

The report below is retained as the original audit record. It predates the React/Vite dashboard migration, so its EJS/Alpine snapshot and some locations are no longer current. Each finding was checked against this checkout before remediation.

| Finding | Validation | Disposition |
| ------- | ---------- | ----------- |
| SEC-001 | Previously valid | Already fixed: the CSRF exemption is limited to header-authenticated `/api/v1/*`; cookie-authenticated dashboard APIs remain protected. |
| BUG-001 | Valid at remaining token/settings call sites | Fixed: all audited async getters are awaited. |
| DEP-001 | Invalid for this checkout | No dependency downgrade applied: the lockfile and installed tree resolve Mongoose 9.9.0 successfully. |
| SEC-002 | Valid | Fixed: log filenames are constrained to direct `.log` children of the log directory using resolved-path containment checks. |
| SEC-003 | Valid | Fixed: `TRUST_PROXY` is explicit, configurable, and defaults to trusted local proxy ranges. |
| SEC-004 | Valid | Fixed: API → worker actions use a durable BullMQ command queue with timestamped, nonce-bearing HMAC payloads; command data is signature-bound and short-lived replays are rejected. |
| BUG-002 | Previously valid | Already fixed: `refreshData()` awaits all async collections with `Promise.all`. |
| REL-001 | Valid | Fixed: shutdown drains the BullMQ worker before closing WhatsApp, Redis, and MongoDB resources. |
| SEC-005 | Valid | Fixed: the dummy Argon2 hash is generated with the production hashing parameters during auth initialization. |
| PERF-001 | Valid | Fixed: document sends stream from a file URL rather than synchronously reading the whole file. |
| PERF-002 | Valid | Fixed: queue, scheduler, and calendar recipient labels now use bounded bulk lookups instead of per-row queries. |
| DATA-001 | Valid architectural risk | Deferred: moving campaign recipients to a separate collection requires a data migration. |
| DATA-002 | Valid | Fixed: terminal queue records receive `processedAt` and a 30-day TTL index. |
| BUG-003 | Valid | Fixed: single-process QR state stores the generated data URL. |
| REL-002 | Valid architectural debt | Fixed: BullMQ is now the sole message execution engine. `start:single` embeds the same worker runtime instead of starting the MongoDB poller. Mongo/Bull records share one job ID and are reconciled when the worker starts. |
| PERF-003 | Valid | Fixed: log pagination and counts now stream lines instead of loading the complete file. |
| NAME-001 | Valid maintainability debt | Deferred: removing the normalization shim requires an API field migration. |
| QUAL-001 | Valid maintainability debt | Deferred: splitting the WhatsApp service is a larger refactor, not a safe audit patch. |
| BP-001 | Partly valid | Deferred for targeted review because several silent catches intentionally guard optional cleanup or browser capabilities. |
| CONF-001 | Superseded | The dashboard is a React SPA; Express view caching is no longer configured. |
| DEP-002 | Valid migration item | Deferred: Multer major-version migration needs upload compatibility testing. |
| INFO-001 | Valid | Fixed: `.env.example` documents MongoDB/Redis and no longer references SQLite. |
| INFO-002 | Valid reproducibility concern | Fixed in repository configuration: `package-lock.json` is no longer ignored and is ready to track. |
| INFO-003 | Valid | Fixed: the limiter comment now matches the configured five attempts. |

Additional validated fixes include terminal-only campaign failure counters, deterministic recurring jobs, queue-aware cancel/reschedule operations, upload cleanup, and worker-owned contact/JID validation. Regression coverage now includes signed commands and payload tampering, queue reconciliation/rollback, recurrence calendar edges, campaign retries, JID normalization, request timeouts, and log-path containment. The original health score and counts below are historical and have not been recomputed.

During the later deployment/documentation review, the formerly out-of-scope public API middleware was also validated. Its asynchronous API-key lookup and usage accounting are now awaited, invalid keys fail closed, configured rate limits use the stored camelCase field, and Origin/IP allowlists are enforced. Dedicated middleware regression tests cover those paths.

### Dependency audit follow-up

The vulnerable SheetJS package was replaced with a bounded CSV/XLSX reader, Vite was upgraded to 6.4.3, and direct/transitive UUID use is pinned to a patched release. `npm audit` now reports two high-severity package entries for one React Router advisory affecting RSC action handling. This SPA uses only `BrowserRouter` and defines no React Server Components, data routers, actions, or server-action endpoints, so the vulnerable execution path is not present. The latest installed 7.x release is retained because the registry's suggested downgrade reintroduces several older XSS, redirect, deserialization, and denial-of-service advisories; no patched 8.3.0 package is currently published.

## 1. Executive Summary

The worker process and admin dashboard are functionally complete and architecturally clean — the API/worker split, the BullMQ message pipeline, and the Redis → Socket.io broadcast bridge are all sensibly designed. The main blocker for the next deploy is a class of **bugs introduced by the SQLite → MongoDB migration**: several dashboard controllers and worker helpers still call functions as if they were synchronous, but the implementations now return Promises. The Token-management page, the `/session/*` JSON endpoints, the queue listing, and `refreshData()` all silently render `Promise` literals into JSON / HTML.

Second-order concerns are the CSRF gap on cookie-authenticated JSON routes under `/api/templates/*` and `/api/v1/tokens/*`, an unauthenticated Redis pub/sub command channel that can log out the WhatsApp session, a path-traversal weakness in the log-file controller, and a Mongoose version pin that does not exist on npm.

Headline recommendation: ship the `await` fixes, gate the dashboard's JSON-under-`/api/` mutation routes behind CSRF, sign the Redis command-channel payloads (or require `REDIS_PASSWORD`), and pin Mongoose to a real released version.

## 2. Project Snapshot

| Item             | Detail |
| ---------------- | ------ |
| Stack / Language | Node.js ESM (≥18), browser JS (Alpine.js 3) |
| Framework(s)    | Express 4, Socket.io 4, BullMQ 5, Mongoose, Baileys 7.0.0-rc13, EJS, Tailwind v4 + DaisyUI |
| Project type    | Admin dashboard (HTTP + WS) + background worker (BullMQ + Baileys) |
| Files reviewed  | ~55 (dashboard controllers, worker entrypoint, BullMQ message processor, services consumed by the above, related routes/middleware, views) |
| Key integrations | MongoDB, Redis (BullMQ + Pub/Sub), Baileys WhatsApp, FFmpeg (audio/video), Telegram (notifications) |

## 3. Health Score

- **Overall:** 65/100

| Category        | Score | Justification |
| --------------- | ----- | ------------- |
| Security        | 60/100 | Strong primitives (Argon2id, helmet, CSRF, JWT cookies with `SameSite=Strict`, audit middleware). Gap: CSRF skipped on cookie-auth `/api/*` JSON routes; `req.ip` used without `trust proxy`; Redis command channel not signed; `startsWith` path-traversal in logs. |
| Performance     | 65/100 | BullMQ rate-limit / indexes are sensible. Drags: N+1 Contact regex lookups per job, `readFileSync` on 50 MB documents, large embedded `recipients[]`. |
| Reliability     | 55/100 | Worker SIGTERM does not drain BullMQ; dashboard renders silently fail because async getters return Promises; QR mirror reads wrong key in single-process mode. |
| Maintainability | 60/100 | Clean module boundaries; legacy poll-based queue (`services/queue.js`) and the snake_case `_normalize` shim still coexist with BullMQ → two truths to keep aligned. |
| Code Quality    | 65/100 | Idiomatic ESM, consistent file headers, but `src/services/whatsapp.js` is 1,374 lines and mixes connection lifecycle, sends, sync, and broadcast. |

## 4. Findings Summary

| Severity | Count |
| -------- | ----- |
| Critical | 3     |
| High     | 5     |
| Medium   | 7     |
| Low      | 6     |
| Info     | 3     |

| ID       | Severity | Category    | Title                                                                                  | Location |
| -------- | -------- | ----------- | -------------------------------------------------------------------------------------- | -------- |
| SEC-001  | Critical | Security    | CSRF skipped on cookie-auth dashboard JSON routes under `/api/*`                       | [src/index.js:128-133](src/index.js#L128-L133) |
| BUG-001  | Critical | Bugs        | Async getters called without `await` — Promises rendered into JSON / EJS               | [src/controllers/dashboardController.js:738](src/controllers/dashboardController.js#L738) |
| DEP-001  | Critical | Dependencies| `mongoose: ^9.3.0` resolves to no published npm release                                 | [package.json:54](package.json#L54) |
| SEC-002  | High     | Security    | Path traversal via `startsWith` in log file controller                                  | [src/services/logs.js:106](src/services/logs.js#L106) |
| SEC-003  | High     | Security    | `req.ip` used for login rate-limit without `app.set('trust proxy')`                     | [src/middleware/auth.js:89-91](src/middleware/auth.js#L89-L91) |
| SEC-004  | High     | Security    | Redis pub/sub COMMAND channels unauthenticated — anyone with Redis access can logout WA | [src/worker.js:58-86](src/worker.js#L58-L86) |
| BUG-002  | High     | Bugs        | `refreshData()` reads `.length` on Promises                                             | [src/services/whatsapp.js:1307-1311](src/services/whatsapp.js#L1307-L1311) |
| REL-001  | High     | Reliability | Worker SIGTERM does not drain BullMQ in-flight jobs                                     | [src/worker.js:138-146](src/worker.js#L138-L146) |
| SEC-005  | Medium   | Security    | Argon2 `DUMMY_HASH` is not a valid hash — timing-attack defence fails open              | [src/services/auth.js:23-25](src/services/auth.js#L23-L25) |
| PERF-001 | Medium   | Performance | `fs.readFileSync` on 50 MB documents on the worker hot path                             | [src/services/whatsapp.js:1182](src/services/whatsapp.js#L1182) |
| PERF-002 | Medium   | Performance | N+1 Contact regex lookup per job in `getJobs` / `getUpcomingScheduled`                  | [src/services/queue.js:111-140](src/services/queue.js#L111-L140) |
| DATA-001 | Medium   | Data Layer  | Embedded `Campaign.recipients[]` risks the 16 MB BSON limit                              | [src/models/Campaign.js:74](src/models/Campaign.js#L74) |
| DATA-002 | Medium   | Data Layer  | `MessageQueue` collection has no automatic retention                                     | [src/services/queue.js:413-421](src/services/queue.js#L413-L421) |
| BUG-003  | Medium   | Bugs        | Single-process QR rendering stores raw QR string in `connectionState.qr`                 | [src/services/whatsapp.js:474-491](src/services/whatsapp.js#L474-L491) |
| REL-002  | Medium   | Reliability | Legacy `services/queue.js` polling coexists with BullMQ — split-mode never starts it     | [src/services/queue.js:329-368](src/services/queue.js#L329-L368) |
| PERF-003 | Low      | Performance | `getLogsFromFile` reads the entire log file into memory before paginating                | [src/services/logs.js:114](src/services/logs.js#L114) |
| NAME-001 | Low      | Naming      | snake_case + camelCase shim via `_normalize`                                              | [src/services/queue.js:449-467](src/services/queue.js#L449-L467) |
| QUAL-001 | Low      | Code Quality| `whatsapp.js` is a 1,374-line god module                                                  | [src/services/whatsapp.js](src/services/whatsapp.js) |
| BP-001   | Low      | Best Practices | Silent `catch { /* ignore */ }` blocks across the dashboard/worker boundary           | [src/index.js:291](src/index.js#L291) |
| CONF-001 | Low      | Configuration | `view cache: false` in every environment                                                | [src/index.js:144](src/index.js#L144) |
| DEP-002  | Low      | Dependencies| `multer ^1.4.5-lts.1` is maintenance-only                                                | [package.json:56](package.json#L56) |
| INFO-001 | Info     | Documentation | `.env.example` still references retired SQLite (`DATABASE_PATH`)                       | [.env.example:18-19](.env.example#L18-L19) |
| INFO-002 | Info     | Configuration | `npm-shrinkwrap.json` deleted (per `git status`) — reproducible installs lost          | git status |
| INFO-003 | Info     | Documentation | Stale comment: login limiter says "10 attempts" but `max: 5`                            | [src/middleware/auth.js:79-82](src/middleware/auth.js#L79-L82) |

> **Why no `unsafe-eval` finding?** Verified against Alpine.js docs (alpinejs.dev/advanced/csp): the standard `cdn.min.js` requires `'unsafe-eval'` because Alpine uses the `Function()` constructor for inline expressions (`x-on:click="targetType = type.id; target = ''"`, `x-init="$watch(...)"`, etc.). The `@alpinejs/csp` build avoids `'unsafe-eval'` but does **not** support inline statements — only restricted property/method references via `x-data`. The dashboard's views use the inline form pervasively (compose.ejs alone has dozens). Removing `'unsafe-eval'` therefore requires a full Alpine refactor and is not a defect of the current CSP. The CSP as written is the correct trade-off for this codebase.

## 5. Detailed Findings

### SEC-001 CSRF skipped on cookie-auth dashboard JSON routes under `/api/*`

- **Severity:** Critical
- **Category:** Security
- **Location:** [src/index.js:128-133](src/index.js#L128-L133), [src/routes/templatesMg.js:19-44](src/routes/templatesMg.js#L19-L44), [src/routes/api.js:68-78](src/routes/api.js#L68-L78)
- **Confidence:** High
- **Problem:** The global CSRF gate exempts every path that starts with `/api/`. That exemption is correct for the X-API-Key external API, **but the dashboard also serves cookie-authenticated JSON routes from `/api/`**: `/api/templates/*` (PUT/POST/DELETE) and `/api/v1/tokens/*` (POST/PATCH/POST regenerate/DELETE). Both groups are protected by `requireAuth`, which reads the JWT from the `auth_token` cookie — so they accept ambient browser cookies with no CSRF check.
- **Impact:** A logged-in admin lured to a malicious page can have:
  - API tokens silently created, regenerated, or deleted (via `/api/v1/tokens/*`);
  - templates created or wiped, and bulk-send campaigns kicked off via `/api/templates/:id/bulk-send`.
  `sameSite: "strict"` on the cookie blocks the easiest cross-site cases, but it is not a full substitute for CSRF tokens (top-level navigations, same-site iframes in some setups, and older clients all weaken `SameSite`).
- **Evidence:**
  ```js
  // src/index.js
  app.use((req, res, next) => {
    if (req.path === "/ws" || req.path.startsWith("/api/")) {
      return next();              // ← skips CSRF for cookie-auth /api/templates/* too
    }
    csrfProtection(req, res, next);
  });
  ```
- **Recommendation:** Move the exemption from "path prefix" to "auth scheme". The cleanest split is to put the external API under a path that is clearly distinct from the dashboard JSON. Until that refactor, branch by route in the CSRF middleware:
  ```js
  // Header-key endpoints — no cookies, no CSRF needed
  const HEADER_AUTH_PATHS = ["/api/v1/messages", "/api/v1/templates"]; // GET templates is shared
  app.use((req, res, next) => {
    if (req.path === "/ws") return next();
    if (HEADER_AUTH_PATHS.some(p => req.path.startsWith(p))) return next();
    csrfProtection(req, res, next);
  });
  ```
  Add Origin/Referer validation on cookie-auth JSON routes as defence-in-depth.
- **Effort:** Small
- **References:** OWASP CSRF, CWE-352

### BUG-001 Async getters called without `await` — Promises rendered into JSON / EJS

- **Severity:** Critical
- **Category:** Bugs & Logic Errors
- **Location:**
  - Dashboard: [src/controllers/dashboardController.js:705](src/controllers/dashboardController.js#L705), [:738](src/controllers/dashboardController.js#L738)
  - Token UI handlers: [src/controllers/apiController.js:244](src/controllers/apiController.js#L244), [:294](src/controllers/apiController.js#L294), [:316](src/controllers/apiController.js#L316), [:336](src/controllers/apiController.js#L336), [:351](src/controllers/apiController.js#L351), [:368](src/controllers/apiController.js#L368)
  - Session JSON endpoints: [src/controllers/sessionController.js:100](src/controllers/sessionController.js#L100), [:113](src/controllers/sessionController.js#L113), [:126](src/controllers/sessionController.js#L126)
  - Campaign list / new page: [src/controllers/campaignController.js:66-67](src/controllers/campaignController.js#L66-L67), [:109-112](src/controllers/campaignController.js#L109-L112)
  - Worker-side scheduler / queue: [src/services/scheduler.js:69](src/services/scheduler.js#L69), [src/services/queue.js:110](src/services/queue.js#L110)
- **Confidence:** High
- **Problem:** After the SQLite → MongoDB migration the following are now **async**: `apiTokens.{listTokens, createToken, regenerateKey, deleteToken, getToken, updateToken}`, `whatsapp.{getContacts, getGroups, getChannels}`, and `auth.getSecurityStatus`. Callers were not updated and pass the raw Promise into `res.json(...)` / `res.render(...)` / `.find(...)`.
- **Impact:** (dashboard-only impacts listed)
  - **`GET /api-access`** renders `tokens = Promise` into the EJS table → page either crashes or shows nothing.
  - **`POST /api/v1/tokens`** (admin token-create UI) responds with "Save it now, it won't be shown again." but `data` is a Promise — admins never see the generated token.
  - **`POST /api/v1/tokens/:id/regenerate`** and **`DELETE /api/v1/tokens/:id`** never enter the 404 branch because `result` is a truthy Promise.
  - **`GET /settings`** renders `securityStatus = Promise`.
  - **`GET /session/contacts`**, **`/groups`**, **`/channels`** return `{}` (Promise serialised) instead of arrays.
  - **`GET /campaign`** and **`/campaign/new`** render with `waGroups = Promise`, `waContacts = Promise`, breaking the modal selectors.
  - **`GET /queue`** triggers a `TypeError` at `waContacts.find(...)` because `getContacts()` is a Promise — the page 500s.
  - **`GET /scheduled`** (scheduler.getUpcomingScheduled) same TypeError.
- **Evidence:**
  ```js
  // src/controllers/dashboardController.js
  export function showApiAccess(req, res) {
    const tokens = apiTokens.listTokens(); // ← Promise, not array
    res.render("api_access/index", { ... tokens });
  }

  // src/services/queue.js  (getJobs)
  const waContacts = getContacts();                 // ← Promise
  return Promise.all(docs.map(async (job) => {
    const waC = waContacts.find(c => c.jid===job.jid); // ← TypeError
  }));

  // src/services/scheduler.js (getUpcomingScheduled)
  const waContacts = getContacts();                 // ← Promise
  ...
  const waC = waContacts.find(c => c.jid === job.jid); // ← TypeError
  ```
- **Recommendation:** Add `await` at every listed site. Concrete fixes:
  ```js
  // dashboardController.showApiAccess
  export async function showApiAccess(req, res) {
    const tokens = await apiTokens.listTokens();
    res.render("api_access/index", { ... tokens });
  }
  // dashboardController.showSettings — line 705
  const securityStatus = (await getSecurityStatus(req.user.userId)) || { ... };

  // sessionController.getSessionContacts/Groups/Channels
  export async function getSessionContacts(req, res) {
    const contacts = await getContacts();
    return sendSuccess(res, contacts);
  }

  // campaignController.showCampaigns
  waGroups   = (await getGroups())   || [];
  waContacts = (await getContacts()) || [];

  // services/queue.js getJobs + services/scheduler.js getUpcomingScheduled
  const waContacts = await getContacts();

  // apiController token handlers
  const tokens   = await apiTokens.listTokens();
  const tokenData = await apiTokens.createToken({...});
  const result    = await apiTokens.regenerateKey(id);
  const success   = await apiTokens.deleteToken(id);
  const token     = await apiTokens.getToken(id);
  const success   = await apiTokens.updateToken(id, data);
  ```
  Add an ESLint rule (`promise/no-return-wrap` + `promise/always-return`, or `@typescript-eslint/no-floating-promises` after a TS migration) so this class of bug is caught at lint.
- **Effort:** Small (mechanical, ~15 call sites)

### DEP-001 `mongoose: ^9.3.0` does not exist on npm

- **Severity:** Critical
- **Category:** Deprecations & Outdated Dependencies
- **Location:** [package.json:54](package.json#L54)
- **Confidence:** Medium (verify with `npm view mongoose versions --json`)
- **Problem:** As of the audit date the published Mongoose major line is `8.x`. The pin `^9.3.0` is not a published version — a clean `npm install` either errors out (`No matching version found`) or silently resolves to whatever the local cache happened to contain.
- **Impact:** Fresh CI / Docker installs fail; any working machine is in lockfile-drift territory. The shrinkwrap was also removed (INFO-002), compounding the risk.
- **Recommendation:** Pin to the latest released 8.x (e.g. `^8.8.0`), regenerate `package-lock.json`, commit it.
- **Effort:** Trivial

### SEC-002 Path traversal via `startsWith` in log controller

- **Severity:** High
- **Category:** Security
- **Location:** [src/services/logs.js:106](src/services/logs.js#L106), [:162](src/services/logs.js#L162), [:182](src/services/logs.js#L182)
- **Confidence:** High
- **Problem:** `getLogsFromFile`, `getLogFilePath`, and `deleteLogFile` construct the target as `path.join(logsDir, filename)` then guard with `filePath.startsWith(logsDir)`. Because `logsDir` carries no trailing separator, a filename like `../logs-evil/passwd` resolves to `/project/logs-evil/passwd` — which still satisfies `startsWith("/project/logs")`.
- **Impact:** Authenticated admin (so reach is limited) can read or delete files in any directory whose absolute path begins with the `logs` prefix (`logs-archive/`, `logs.bak`, etc.). This bypasses the intended sandbox.
- **Evidence:**
  ```js
  const filePath = path.join(logsDir, filename);
  if (!filePath.startsWith(logsDir)) {   // ← passes "/project/logs-evil/x"
    throw new Error("Invalid file path");
  }
  ```
- **Recommendation:** Resolve to absolute, compute relative, reject `..`-escape and absolute paths:
  ```js
  const filePath = path.resolve(logsDir, filename);
  const rel = path.relative(logsDir, filePath);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Invalid file path");
  }
  ```
- **Effort:** Trivial
- **References:** CWE-22

### SEC-003 `req.ip` used for login rate-limit without `trust proxy`

- **Severity:** High
- **Category:** Security
- **Location:** [src/middleware/auth.js:89-91](src/middleware/auth.js#L89-L91)
- **Confidence:** High
- **Problem:** `loginRateLimiter` keys by `${req.ip}:${username}`. No `app.set("trust proxy", ...)` is configured in `src/index.js`, so behind a reverse proxy (nginx, Cloudflare, ALB) every request appears to originate from the proxy IP (often `127.0.0.1`).
- **Impact:** All admins (and attackers) share a single rate-limit bucket. An attacker can drain another admin's quota; conversely, lockouts cascade across legitimate users.
- **Evidence:**
  ```js
  keyGenerator: (req) => `${req.ip}:${req.body?.username || "unknown"}`,
  ```
- **Recommendation:** Set `app.set("trust proxy", ...)` explicitly. The conservative value `"loopback, linklocal, uniquelocal"` is appropriate when behind a same-host proxy; behind a known fronting CDN, use a numeric hop count or the CDN's CIDR list.
- **Effort:** Trivial
- **References:** OWASP A07, [express docs: trust proxy](https://expressjs.com/en/guide/behind-proxies.html)

### SEC-004 Unauthenticated Redis command channels can logout / connect the WA worker

- **Severity:** High
- **Category:** Security / Architecture
- **Location:** [src/worker.js:58-86](src/worker.js#L58-L86), [src/events/channels.js:33-37](src/events/channels.js#L33-L37), [src/config/redis.js:11-21](src/config/redis.js#L11-L21)
- **Confidence:** High
- **Problem:** The worker subscribes to fixed Redis channels (`wa:cmd:connect`, `wa:cmd:logout`, `wa:cmd:refresh`). The handlers call `deleteSession()`, `startConnection()`, and `refreshData()` — no auth, no nonce, no replay guard. Anyone with `PUBLISH` access to the same Redis instance can trigger them, including any other service co-tenanted on the same Redis, or any process inside the network if Redis was inadvertently bound publicly.
- **Impact:** External logout-of-WhatsApp is one `PUBLISH wa:cmd:logout {}` away. `.env.example` ships `REDIS_PASSWORD` commented out, so the default footgun is wide open.
- **Evidence:**
  ```js
  // src/worker.js
  cmdSub.on("message", async (channel) => {
    switch (channel) { case COMMANDS.LOGOUT: await deleteSession(); ... }
  });
  ```
- **Recommendation:** (1) Refuse to boot the worker in production without `REDIS_PASSWORD`. (2) Sign command payloads with `config.sessionSecret`: emit `{ts, nonce, cmd, sig: HMAC(secret, ts|nonce|cmd)}` and reject stale (>30 s) or duplicate nonces. (3) Document that the Redis host must be private.
- **Effort:** Medium
- **References:** CWE-306

### BUG-002 `refreshData()` returns `undefined` counts

- **Severity:** High
- **Category:** Bugs & Logic Errors
- **Location:** [src/services/whatsapp.js:1307-1311](src/services/whatsapp.js#L1307-L1311)
- **Confidence:** High
- **Problem:** `getContacts()`, `getGroups()`, `getChannels()` are now async; `refreshData()` reads `.length` on each before any `await`. `Promise.length` is `undefined`.
- **Impact:** `POST /session/refresh` reports `{ contacts: undefined, groups: undefined, channels: undefined }` to the dashboard, breaking the counters.
- **Evidence:**
  ```js
  return {
    contacts: getContacts().length,
    groups:   getGroups().length,
    channels: getChannels().length,
  };
  ```
- **Recommendation:**
  ```js
  const [c, g, ch] = await Promise.all([getContacts(), getGroups(), getChannels()]);
  return { contacts: c.length, groups: g.length, channels: ch.length };
  ```
- **Effort:** Trivial

### REL-001 Worker SIGTERM does not drain BullMQ in-flight jobs

- **Severity:** High
- **Category:** Error Handling & Resilience
- **Location:** [src/worker.js:138-146](src/worker.js#L138-L146)
- **Confidence:** High
- **Problem:** Both SIGINT and SIGTERM handlers immediately `process.exit(0)`. BullMQ exposes `worker.close()` which waits for the active job to finish (or returns it to the queue) — that call is not made. Active sends are interrupted mid-flight and BullMQ marks them as stalled.
- **Impact:** Messages may be sent twice (BullMQ stalled-job re-enqueue), or media uploads may be left half-finished. The `nodemon`-style `--watch` dev loop amplifies this: every code change kicks an in-flight send.
- **Evidence:**
  ```js
  process.on("SIGINT",  () => { workerLogger.info(...); process.exit(0); });
  process.on("SIGTERM", () => { workerLogger.info(...); process.exit(0); });
  ```
- **Recommendation:**
  ```js
  const shutdown = async () => {
    try { await worker.close(); } catch (e) { workerLogger.warn({ err: e }, "worker.close failed"); }
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  ```
- **Effort:** Trivial

### SEC-005 Argon2 `DUMMY_HASH` defeats its own constant-time purpose

- **Severity:** Medium
- **Category:** Security
- **Location:** [src/services/auth.js:23-25](src/services/auth.js#L23-L25), [:69-93](src/services/auth.js#L69-L93)
- **Confidence:** High
- **Problem:** `DUMMY_HASH` is a fabricated string — its `$argon2id$v=19$m=65536,t=3,p=4$...` prefix is correct but the base64 salt/hash portions are not real Argon2 output. `argon2.verify` throws on parse; the wrapper catches and returns `false`. The exception path is markedly faster than a real verify, so the "constant-time" goal (preventing username enumeration via timing) is not achieved.
- **Impact:** Timing-based username enumeration on `/auth/login`.
- **Evidence:**
  ```js
  const DUMMY_HASH = "$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQxMjM0NTY3OA$xvJP0aLJz3P6...";
  ```
- **Recommendation:** Generate a real dummy hash once on boot:
  ```js
  let DUMMY_HASH;
  export async function initAuth() {
    DUMMY_HASH = await argon2.hash(crypto.randomBytes(32).toString("hex"), ARGON2_OPTIONS);
  }
  // Call initAuth() from start() in src/index.js before serving.
  ```
- **Effort:** Trivial
- **References:** CWE-208

### PERF-001 `fs.readFileSync` of 50 MB documents on the worker hot path

- **Severity:** Medium
- **Category:** Performance & Scalability
- **Location:** [src/services/whatsapp.js:1182](src/services/whatsapp.js#L1182)
- **Confidence:** High
- **Problem:** `sendDocumentMessage` synchronously reads the whole document into a Buffer, blocking the worker event loop for the duration of the read. Up to 50 MB per call. Other senders use `{ url: path }` (Baileys streams from disk) — only the document path regresses.
- **Impact:** Latency spikes; under load, Baileys WS heartbeats can be missed and the worker can falsely think it has disconnected.
- **Evidence:**
  ```js
  const document = fs.readFileSync(documentPath);
  // ...
  const result = await sock.sendMessage(jid, { document, mimetype, fileName: displayFilename, caption });
  ```
- **Recommendation:** Match the other senders and pass a URL:
  ```js
  const result = await sock.sendMessage(jid, {
    document: { url: documentPath },
    mimetype, fileName: displayFilename, caption,
  });
  ```
  Also wire `cleanupFile(documentPath)` after the send (it's missing from `messageProcessor.js` for the document path — only the dashboard-side enqueue handles cleanup).
- **Effort:** Trivial

### PERF-002 N+1 Contact regex lookup per job in `getJobs` / `getUpcomingScheduled`

- **Severity:** Medium
- **Category:** Performance
- **Location:** [src/services/queue.js:111-140](src/services/queue.js#L111-L140), [src/services/scheduler.js:71-97](src/services/scheduler.js#L71-L97)
- **Confidence:** High
- **Problem:** For every job in the listing, a `Contact.findOne({ $or: [{ phoneNumber }, { phoneNumber: { $regex: phoneNumber + "$" } }] })` runs. The regex prevents an index scan and is also a small ReDoS concern if `phoneNumber` ever contains regex metacharacters.
- **Impact:** `/queue` and `/scheduled` page load times grow linearly with both tables. On a 10k-job queue with 5k contacts the page becomes unusable.
- **Evidence:**
  ```js
  const local = await Contact.findOne({
    $or: [{ phoneNumber }, { phoneNumber: { $regex: phoneNumber + "$" } }],
  }).lean();
  ```
- **Recommendation:** Collect all phone numbers, do one `Contact.find({ phoneNumber: { $in: list } })`, build a `Map`, then enrich. Normalize phone numbers to E.164 at insert time so equality suffices and the regex branch can be dropped entirely.
- **Effort:** Small

### DATA-001 Embedded `Campaign.recipients[]` risks 16 MB BSON limit

- **Severity:** Medium
- **Category:** Data Layer
- **Location:** [src/models/Campaign.js:74](src/models/Campaign.js#L74), [src/services/campaign.js:200-218](src/services/campaign.js#L200-L218)
- **Confidence:** High
- **Problem:** Recipients are stored as an embedded array inside each Campaign document. At ~150 bytes per recipient the 16 MB BSON limit caps a campaign at ~100k recipients. `updateRecipientStatus` does positional `$set` on the array per send — write contention scales linearly with array size.
- **Impact:** Large labels / contact groups silently fail at insert; for medium campaigns, write throughput degrades as progress accumulates.
- **Recommendation:** Move recipients to a sibling `CampaignRecipient` collection keyed by `(campaignId, index)`. Keep denormalized `sentCount` / `failedCount` on Campaign for the dashboard summary.
- **Effort:** Medium

### DATA-002 `MessageQueue` retention is manual

- **Severity:** Medium
- **Category:** Data Layer
- **Location:** [src/services/queue.js:413-421](src/services/queue.js#L413-L421)
- **Confidence:** High
- **Problem:** `cleanOldJobs` exists but is never scheduled. The MongoDB-backed `messagequeues` collection grows unbounded.
- **Recommendation:** Either schedule `cleanOldJobs` from the existing `node-cron` (already a dep), or add a TTL index on `processedAt` for terminal statuses:
  ```js
  MessageQueueSchema.index(
    { processedAt: 1 },
    { expireAfterSeconds: 60*60*24*30, partialFilterExpression: { status: { $in: ["completed","failed","cancelled"] } } }
  );
  ```
- **Effort:** Small

### BUG-003 Single-process QR rendering stores raw QR string in `connectionState.qr`

- **Severity:** Medium
- **Category:** Bugs & Logic Errors
- **Location:** [src/services/whatsapp.js:474-491](src/services/whatsapp.js#L474-L491)
- **Confidence:** High
- **Problem:** On QR arrival the code sets `connectionState.qr = qr` (the raw string from Baileys) and then separately renders a data URL for the WebSocket broadcast. EJS views and `getConnectionState()` consumers receive the raw string, not the renderable data URL.
- **Impact:** In `start:single` mode, the QR rendered on first page load is the raw payload, not the image. The split-mode path is fine — the API mirror re-derives QR via the worker broadcast.
- **Evidence:**
  ```js
  connectionState.status = "qr";
  connectionState.qr = qr;          // ← raw string
  const qrDataUrl = await QRCode.toDataURL(qr, ...);
  broadcast("qr", { qr: qrDataUrl, raw: qr });
  ```
- **Recommendation:** Store the data URL in `connectionState.qr` and keep `qr` raw only locally:
  ```js
  const qrDataUrl = await QRCode.toDataURL(qr, { width: 300, margin: 2 });
  connectionState.qr = qrDataUrl;
  broadcast("qr", { qr: qrDataUrl, raw: qr });
  ```
- **Effort:** Trivial

### REL-002 Legacy `services/queue.js` polling coexists with BullMQ

- **Severity:** Medium
- **Category:** Architecture / Reliability
- **Location:** [src/services/queue.js:329-368](src/services/queue.js#L329-L368), wired in [src/index.js:306-311](src/index.js#L306-L311)
- **Confidence:** High
- **Problem:** `startQueueProcessor()` (MongoDB poll loop) is only invoked when `WORKER_MODE !== "separate"`. Split mode is the documented default — so in production this poller is dead code, **but** its data-shaping helpers (`_normalize`, `getJobs`, `getUpcomingScheduled`-via-`scheduler.js`) are still used by the dashboard. Two truths to keep aligned: (a) BullMQ delayed-job semantics, (b) MongoDB poll semantics.
- **Impact:** Cognitive overhead; every BullMQ feature added has to be mirrored or guarded. BUG-001 surfaced largely *because* dashboard code reaches into the legacy layer.
- **Recommendation:** Once dashboard helpers move to BullMQ APIs (`messageQueue.getDelayed()`, etc.), delete `processPendingJobs`, `processJob`, `handleRecurrence`, `startQueueProcessor`, and `stopQueueProcessor` from `services/queue.js`. Keep only the CRUD helpers the dashboard actually still needs.
- **Effort:** Medium

### PERF-003 `getLogsFromFile` reads the entire log file into memory

- **Severity:** Low
- **Category:** Performance
- **Location:** [src/services/logs.js:114](src/services/logs.js#L114)
- **Confidence:** High
- **Problem:** `fs.readFileSync(filePath, "utf-8") + split("\n")` works for small files but pino-roll'd production logs may grow to hundreds of MB before rotation. Pagination still walks the whole file.
- **Recommendation:** Stream with `readline.createInterface(fs.createReadStream(...))` and short-circuit once `offset + limit` records are collected. For reverse-chronological reading, do a tailing read.
- **Effort:** Small

### NAME-001 snake_case + camelCase shim layer

- **Severity:** Low
- **Category:** Naming & Readability
- **Location:** [src/services/queue.js:449-467](src/services/queue.js#L449-L467)
- **Confidence:** High
- **Problem:** Every read from `MessageQueue` runs through `_normalize` to expose legacy snake_case fields (`job_id`, `schedule_at`, `media_path`, etc.). Views and JS consume both shapes inconsistently — the dashboard JS sees `job_id` while Mongoose models expose `jobId`.
- **Recommendation:** Pick camelCase (Mongoose convention) and update views/JS to match in one pass. Delete `_normalize` after migration.
- **Effort:** Medium

### QUAL-001 `whatsapp.js` is a 1,374-line god module

- **Severity:** Low
- **Category:** Best Practices & Code Quality
- **Location:** [src/services/whatsapp.js](src/services/whatsapp.js)
- **Confidence:** High
- **Problem:** Connection lifecycle, send functions, contact/group/channel sync, persistence, broadcast bridging, audit hooks, mimetype mapping, and QR rendering all live in one file. Difficult to test in isolation.
- **Recommendation:** Split into `connection.js`, `senders.js`, `sync.js`, `broadcast.js`. Aim for ≤ 300 lines per file. This is also a prerequisite for unit-testing.
- **Effort:** Medium

### BP-001 Silent `catch { /* ignore */ }` blocks

- **Severity:** Low
- **Category:** Error Handling
- **Location:** [src/index.js:291](src/index.js#L291), [src/services/contactsStore.js:103](src/services/contactsStore.js#L103), [src/controllers/dashboardController.js:135-137](src/controllers/dashboardController.js#L135-L137), and similar
- **Confidence:** High
- **Problem:** Errors are swallowed without telemetry, masking actual failure modes (Redis parse errors, MongoDB unavailability, label-collection misses).
- **Recommendation:** `logger.debug({ err }, "context")` in each ignored branch — the pino logger is async-safe and the cost is negligible.
- **Effort:** Small

### CONF-001 `view cache: false` in every environment

- **Severity:** Low
- **Category:** Configuration
- **Location:** [src/index.js:144](src/index.js#L144)
- **Confidence:** High
- **Problem:** EJS template caching is disabled globally. In production this re-reads and re-compiles every template on every render.
- **Recommendation:** `app.set("view cache", config.isProd);`
- **Effort:** Trivial

### DEP-002 `multer ^1.4.5-lts.1` is maintenance-only

- **Severity:** Low
- **Category:** Dependencies
- **Location:** [package.json:56](package.json#L56)
- **Confidence:** Medium
- **Problem:** Multer 1.x is in maintenance mode; the actively developed line is 2.x (Busboy 1.x under the hood, several DoS-class fixes).
- **Recommendation:** Plan a migration to multer 2.x. The dashboard upload code is small (`dashboardController.upload`, `templatesMgController.uploadTemplateFiles`, `campaignController.uploadCampaign`, contacts route upload) and the API surface is mostly compatible.
- **Effort:** Small

### INFO-001 `.env.example` still references retired SQLite

- **Severity:** Info
- **Location:** [.env.example:18-19](.env.example#L18-L19)
- **Problem:** `DATABASE_PATH=./data/database.sqlite` and the "Leave empty to run in legacy SQLite-only mode" comment contradict the deletion of `src/database/*`.
- **Recommendation:** Remove SQLite mentions; mark MongoDB and Redis as required; flag `WORKER_MODE=separate` as the recommended default.

### INFO-002 `npm-shrinkwrap.json` deleted from VCS

- **Severity:** Info
- **Location:** git status (`D npm-shrinkwrap.json`)
- **Problem:** Lockfile no longer committed — `npm ci` reproducibility lost. Compounds DEP-001.
- **Recommendation:** Commit `package-lock.json` (or restore the shrinkwrap) and add a CI gate that runs `npm ci` from a clean cache.

### INFO-003 Stale comment about login attempts

- **Severity:** Info
- **Location:** [src/middleware/auth.js:79-82](src/middleware/auth.js#L79-L82)
- **Problem:** Comment says "10 attempts per 15 minutes" but `max: 5`.
- **Recommendation:** Align the comment to the value (or vice versa).

## 6. Quick Wins

- Fix [BUG-001](#bug-001-async-getters-called-without-await--promises-rendered-into-json--ejs) — mechanical `await` additions, restores `/api-access`, `/settings`, `/session/*`, `/campaign`, `/queue`, `/scheduled`.
- Fix [BUG-002](#bug-002-refreshdata-returns-undefined-counts) — one function, ~3 lines.
- Fix [BUG-003](#bug-003-single-process-qr-rendering-stores-raw-qr-string-in-connectionstateqr) — one assignment.
- Fix [SEC-002](#sec-002-path-traversal-via-startswith-in-log-controller) — switch to `path.relative`.
- Fix [SEC-005](#sec-005-argon2-dummy_hash-defeats-its-own-constant-time-purpose) — generate the dummy hash at boot.
- Fix [PERF-001](#perf-001-fsreadfilesync-of-50-mb-documents-on-the-worker-hot-path) — switch the document sender to `{ url }`.
- Fix [REL-001](#rel-001-worker-sigterm-does-not-drain-bullmq-in-flight-jobs) — `await worker.close()` on shutdown.
- Fix [DEP-001](#dep-001-mongoose-930-does-not-exist-on-npm) — pin to a real Mongoose 8.x and recommit the lockfile.
- Fix [INFO-003](#info-003-stale-comment-about-login-attempts) — comment alignment.

## 7. Prioritized Remediation Roadmap

| Priority           | Finding IDs                                              | Why now                                                                                                  | Est. effort |
| ------------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------- |
| Now (this week)    | DEP-001, BUG-001, BUG-002, BUG-003, SEC-001, SEC-002, REL-001 | App cannot install on a clean machine (Mongoose 9); admin token-mgmt UI is broken; CSRF gap on cookie-auth JSON; worker eats in-flight jobs on reload. | Small × 6, Med × 1 |
| Next (this sprint) | SEC-003, SEC-004, SEC-005, PERF-001, PERF-002, REL-002 | Production correctness/security debt that becomes critical under proxy or multi-tenant deployments and under load. | Small × 4, Med × 2 |
| Later (backlog)    | DATA-001, DATA-002, QUAL-001, NAME-001, PERF-003, BP-001, CONF-001, DEP-002, INFO-* | Quality, scalability ceiling, and modernisation work that is safe to defer. | Small × 5, Med × 3 |

## 8. Strengths

- **Clean two-process topology.** The API/worker split, the Redis pub/sub bridge, and the `CHANNELS`/`COMMANDS` constants ([src/events/channels.js](src/events/channels.js)) keep the boundary explicit and codified.
- **Solid dashboard auth primitives.** Argon2id with strong parameters, JWT in httpOnly + `SameSite=Strict` cookies, rate-limited login, audit-log middleware that scrubs sensitive fields ([src/middleware/audit.js](src/middleware/audit.js)).
- **Real config validation.** Zod schema in [src/lib/config.js](src/lib/config.js) refuses to boot in production if required values are missing.
- **CSP is appropriate for the chosen frontend stack.** Alpine.js's standard build requires `'unsafe-eval'`; the current CSP allows exactly that and nothing more (no `unsafe-inline` for `script-src`, scoped CDN allow-list). If a CSP-build migration is ever wanted, that is a frontend refactor, not a hardening fix.
- **BullMQ campaign jobs are idempotent.** `addCampaignBatch` uses deterministic `campaign-<id>-<index>` job IDs so retries do not double-send ([src/queues/messageQueue.js:121](src/queues/messageQueue.js#L121)).
- **WhatsApp rate-limit defaults.** `concurrency: 1`, `limiter: { max: 30, duration: 60_000 }` is the right posture for anti-ban ([src/worker.js:97-104](src/worker.js#L97-L104)).
- **Sanitization on by default.** `sanitizeBody()` runs globally with an explicit allow-list of password fields skipped, and the global error handler returns the message-only shape in production.
- **Logger redaction.** [src/lib/logger.js](src/lib/logger.js) rewrites JWTs, phone numbers, emails, API keys, and Bearer tokens before persistence.

## 9. Assumptions & Limitations

- Working tree had uncommitted changes (see `git status`); audit lines reference the working tree.
- No `npm install` / `npm test` was run. DEP-001 is inferred from the published npm registry as of 2026-05-29 — verify with `npm view mongoose versions --json` before scheduling the fix.
- The public REST API (`/api/v1/messages/*`, `/api/v1/templates/*`, `/api/v1/working-hours`, public-side multer) was excluded at the user's request; multiple defects exist there as well but are not reported here.
- Dev-credentials fallbacks in `src/lib/config.js` (development-only `JWT_SECRET`, `admin123` default `ADMIN_PASSWORD`) were excluded as not-applicable to the current pre-production phase; revisit before the first deploy.
- The `unsafe-eval` CSP directive is documented as a non-finding because Alpine.js requires it for inline expressions; if the dashboard ever migrates to the `@alpinejs/csp` build (and rewrites all inline `x-on` / `x-init` statements), the directive should be dropped.
- Browser-side XSS in EJS was sampled (`<%- JSON.stringify(...) %>` bootstrap blocks in `dashboard/campaign.ejs`, `dashboard/campaign_detail.ejs`, `dashboard/templates_v2.ejs`, `contacts/index.ejs`) and looked correct (server-controlled, used to seed `window.__*__`), but a complete sweep of all `<%- %>` interpolations is recommended before any feature lets less-trusted authors edit campaign/template content.
