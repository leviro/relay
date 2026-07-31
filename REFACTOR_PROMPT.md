# Refactor Brief — EJS → React SPA

You are migrating the view layer of **wa-schedular** (a WhatsApp scheduling admin panel) from
server-rendered EJS to a Vite + React SPA. Express stays. The background worker stays.
The API stays.

Read this whole file before writing code. Follow it literally.

---

## 1. Non-negotiable rules

These are hard constraints. Violating any one of them breaks production.

### 1.1 Files you must NOT modify

Do not open these to edit, do not refactor them, do not "improve" them:

```
.env  .env.*  .mcp.json
src/services/**        (Baileys socket, WhatsApp send path)
src/workers/**         (BullMQ job processor)
src/queues/**          (queue definitions, job names)
src/models/**          (Mongoose schemas)
src/events/channels.js (Redis channel names)
src/worker.js
src/lib/config.js
uploads/  data/  logs/
```

If a task seems to require changing one of them, **stop and report why** instead of editing.

### 1.2 API contract is frozen

- Do **not** add, rename, remove, or change the method of any Express route.
- Do **not** change any JSON response shape.
- Do **not** change any request body field name.
- The React code adapts to the existing API. Never the reverse.

If an endpoint is missing something the UI needs, say so in your report. Do not invent one.

### 1.3 Security middleware order is load-bearing

`src/index.js` runs, in this exact order:

```
helmet → cors → body parsers → cookie-parser → sanitizeBody() → CSRF → audit → routes
```

Do not reorder, remove, or wrap any of it.

- CSRF is skipped for `/api/*` and `/ws` **by design**. Leave that alone.
- `/api/v1/*` authenticates with the `X-API-Key` header. Not a session. Leave that alone.
- Browser (non-`/api/v1`) mutations must send the CSRF token as the **`X-CSRF-Token`** header.
  Read the token from `<meta name="csrf-token">` in the shell. Same behavior as the current
  `public/js/csrf-util.js`.

### 1.4 Socket.io event names are fixed strings

These come from Redis via `src/events/channels.js` and are re-broadcast verbatim.
**Channel name == event name.** Copy them exactly; a typo silently produces a dead listener.

```
wa:session            wa:qr             wa:sync:progress
wa:campaign:progress  wa:connected      wa:disconnected
wa:status             wa:job:completed  wa:job:failed
wa:label:synced
```

Never hard-code a variant. Never "normalize" them to camelCase.

### 1.5 Dependencies

Allowed to add: `vite`, `@vitejs/plugin-react`, `react`, `react-dom`, `react-router-dom`.

Anything else — a state library, a component kit, a data-fetching library, a date library —
**ask first**. List the package, the reason, and the size. Do not install it yourself.

Tailwind v4 and DaisyUI are already set up (`npm run build:css`). Reuse the existing classes.
Do not introduce a second styling system.

---

## 2. Target architecture

```
Browser
  └── React SPA  (Vite build → public/app/)
        │  fetch() to existing Express routes, X-CSRF-Token header
        │  socket.io-client to existing Socket.io server
        ▼
Express API  (src/index.js — UNCHANGED except the SPA shell route)
        │  BullMQ enqueue                    ▲ Redis pub/sub → Socket.io
        ▼                                    │
Worker  (src/worker.js — UNCHANGED)  ────────┘
```

**One EJS file survives**: a shell that injects the CSRF token and mounts React.

```html
<!-- src/views/app.ejs -->
<meta name="csrf-token" content="<%= csrfToken %>">
<div id="root"></div>
<script type="module" src="/app/assets/index.js"></script>
```

The shell must keep using `res.locals.csrfToken`, which `src/index.js:137` already sets.
That is why the shell stays EJS instead of becoming a static `index.html`.

**Source layout:**

```
client/                 ← new, Vite root
  src/
    main.jsx
    App.jsx             ← router
    lib/api.js          ← fetch wrapper, injects X-CSRF-Token
    lib/socket.js       ← socket.io-client singleton
    components/         ← shared (Sidebar, Toast, ConnectionStatus)
    pages/              ← one per migrated view
vite.config.js          ← build.outDir = "../public/app", base = "/app/"
```

---

## 3. Page inventory and migration order

Migrate **one page per session**. Smallest first — each one teaches the pattern for the next.

| # | EJS view | Paired client JS | Lines | Notes |
|---|---|---|---|---|
| 1 | `auth/login.ejs` | `login-form.js` | 105 | Start here. Own layout (`layouts/auth.ejs`). |
| 2 | `calendar/index.ejs` | `calendar-app.js` | 261 | Uses FullCalendar + `public/css/fullcalendar-theme.css`. |
| 3 | `dashboard/logs.ejs` | `logs-manager.js` | 408 | |
| 4 | `templates/index.ejs` | `templates-manager.js` | 406 | Shares its JS with #10 — do both before deleting the JS. |
| 5 | `api_access/index.ejs` | `api-access.js` | 429 | |
| 6 | `dashboard/session.ejs` | `session-manager.js` | 431 | Realtime: `wa:session`, `wa:qr`, `wa:connected`, `wa:disconnected`. |
| 7 | `dashboard/queue.ejs` | `queue-manager.js` | 439 | Realtime: `wa:job:completed`, `wa:job:failed`. |
| 8 | `dashboard/settings.ejs` | `settings-manager.js` | 523 | |
| 9 | `dashboard/campaign.ejs` | `campaign-manager.js` | 708 | Realtime: `wa:campaign:progress`. |
| 10 | `dashboard/templates_v2.ejs` | `templates-manager.js` | 504 | |
| 11 | `contacts/index.ejs` | `contacts-manager.js` | 1564 | Realtime: `wa:sync:progress`. Large — split into components. |
| 12 | `dashboard/compose.ejs` | `compose-form.js` | 1729 | Largest and most coupled. Do it last. |

**Views with no paired JS** (server-rendered only — migrate alongside their section):
`dashboard/index.ejs` (190), `dashboard/audit.ejs` (148), `dashboard/campaign_detail.ejs` (234),
`dashboard/scheduled.ejs` (155), `404.ejs` (48), `error.ejs` (75).

**Shared chrome** (`layouts/layout.ejs` 178, `partials/sidebar.ejs` 181, `partials/footer.ejs` 11,
`partials/loading.ejs`) becomes React components during step 1. Their JS —
`socket-init.js`, `toast-manager.js`, `connection-status.js`, `page-loader.js`, `csrf-util.js` —
becomes `lib/` and `components/`.

---

## 4. Per-page procedure

Do these in order. Do not skip step 5.

1. **Read** the `.ejs` file and its paired `.js` file in full. Read nothing else.
2. **List every network call** the page makes: method, URL, request body, response shape.
   Write this list into your report before writing any component.
3. **List every Socket.io event** the page subscribes to, copied character-for-character
   from the existing JS.
4. **Write** the React page under `client/src/pages/`. Reuse the existing DaisyUI classes —
   this is a port, not a redesign. Same layout, same labels, same behavior.
5. **Verify** — mandatory before moving on:
   - `npm run build:client` succeeds with no errors.
   - The page renders, loads its data, and every button still works.
   - Realtime updates still arrive (open the page, trigger the event, watch it update).
6. **Only then** delete the old `.ejs` and `.js`. Never delete before step 5 passes.
7. **Report**: what you migrated, what you deleted, what you could not do and why.

---

## 5. Behavior rules while working

- **Scope**: do exactly the page you were asked for. Do not migrate a second page because it
  looked easy. Do not refactor code you were not asked to touch.
- **No silent redesign**: if the EJS has a table, the React has a table. Same columns, same
  order, same empty states, same error messages.
- **No stubs**: do not write `// TODO: implement`. If you cannot finish a page, migrate the
  parts you can, and state plainly in your report which parts are missing and why.
- **No new abstractions** until the same pattern appears in three separate pages.
- **Report honestly**: if the build fails, say so and paste the error. If you skipped a
  feature, say which one. Do not claim a page is done when it is not.
- **When blocked**, stop and report. Do not guess at an API shape, a field name, or an event
  name. Guessed strings fail silently in this codebase.

---

## 6. Definition of done (per page)

- [ ] Page renders at its route inside the SPA shell
- [ ] Every network call from the original works, unchanged
- [ ] Mutations send `X-CSRF-Token`
- [ ] Every Socket.io listener from the original is present, with the exact event string
- [ ] Visual parity with the EJS version (same DaisyUI classes)
- [ ] `npm run build:client` clean
- [ ] Old `.ejs` and `.js` deleted
- [ ] No file from §1.1 was modified
- [ ] Report written

---

## 7. First task

Set up the client scaffold and migrate page 1 only.

1. Create `client/`, `vite.config.js` (`base: "/app/"`, `build.outDir: "../public/app"`),
   and add `"build:client": "vite build"` to `package.json` scripts.
2. Build `App.jsx` with the router, plus `lib/api.js` (CSRF-aware fetch) and
   `lib/socket.js` (socket.io-client singleton).
3. Port `layouts/auth.ejs` as the auth layout component.
4. Port `auth/login.ejs` + `login-form.js` to `client/src/pages/Login.jsx`.
5. Add the shell route in `src/index.js` — **this is the only edit to that file**:
   render `app.ejs` for SPA paths. Do not touch any middleware.
6. Stop. Report. Wait for review before page 2.
