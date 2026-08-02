# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Development (split-process: API + worker, both with --watch)
npm run dev
npm run dev:api          # API server only
npm run dev:worker       # BullMQ worker only

# Production
npm start                # split-process (API + worker)
npm run start:single     # single-process fallback using the shared worker runtime

# Tests (Jest with ESM via --experimental-vm-modules)
npm test
npm test -- tests/auth.test.js                  # single file
npm test -- -t "name of test case"              # by test name

# Lint
npm run lint

# CSS rebuild (Tailwind v4 with DaisyUI)
npm run build:css
```

Running **Node.js 20+**, **MongoDB**, and **Redis** are required for normal operation. `MONGODB_URI` and `REDIS_HOST`/`REDIS_PORT` are read from `.env` (see `.env.example`). `WORKER_MODE=separate` selects the split-process topology; `single` embeds the same worker runtime in the API process.

## Architecture

### Two-process split

This app intentionally runs as **two Node processes** that share state only through MongoDB and Redis:

- **API server** ([src/index.js](src/index.js)) — Express + React/Vite SPA hosting + Socket.io. Handles HTTP and exposes `/api/v1/*`. In split mode it does **not** load Baileys.
- **Worker** ([src/worker.js](src/worker.js)) — owns the Baileys socket and a BullMQ `Worker` consuming the `messages` queue. Concurrency is capped at `1` with a 30-msg/minute limiter (WhatsApp rate-limit safety) — do not raise these without a reason.

The split exists because Baileys keeps a long-lived WebSocket to WhatsApp; restarting the API for an HTTP change must not drop that connection. When editing, keep this boundary clean: **never import `services/whatsapp.js` directly from a controller/route**. Enqueue a BullMQ job instead (see [src/queues/messageQueue.js](src/queues/messageQueue.js)).

`start:single` / `WORKER_MODE=single` is a compatibility fallback that loads the shared BullMQ/Baileys worker runtime into the API process. Both code paths use BullMQ and must keep working.

### Cross-process events: Redis Pub/Sub → Socket.io

The worker publishes to Redis channels declared in [src/events/channels.js](src/events/channels.js) (`wa:session`, `wa:job:completed`, `wa:campaign:progress`, etc.). The API server subscribes to all of them and re-broadcasts each message verbatim on the matching Socket.io event name. **Channel names are the event names** — use the `CHANNELS` constants on both sides; never hard-code strings.

When adding a new realtime event:
1. Add a constant to `CHANNELS`.
2. Publish from the worker with `publisher.publish(CHANNELS.X, JSON.stringify(data))`.
3. Subscribe — already automatic via the `Object.values(CHANNELS)` loop in `index.js`.

### Message pipeline (BullMQ queue `messages`)

Job names are defined in `JobNames` ([src/queues/messageQueue.js](src/queues/messageQueue.js)): `send-text`, `send-media`, `send-album`, `campaign-batch`. The processor lives in [src/workers/messageProcessor.js](src/workers/messageProcessor.js).

- **Scheduling** = BullMQ's `delay` option (not a cron) in both process topologies. `services/scheduler.js` only provides dashboard schedule queries/rescheduling helpers.
- **Campaigns** use `addBulk` with a deterministic `jobId` (`campaign-<id>-<index>`) so re-queueing is idempotent.
- Default retry: 5 attempts, exponential backoff starting at configurable `QUEUE_RETRY_DELAY_MS` (5s by default). Campaign jobs override to 3 attempts / fixed 60s.
- A failing job that throws `"WhatsApp is not connected"` is intentional — BullMQ will retry it once the worker reconnects.

### Persistence model

All data is in **MongoDB** via Mongoose models in [src/models/](src/models/). The SQLite database layer (`src/database/`) has been deleted (see `git status` — `D src/database/*.js`); any reference you find to `DATABASE_PATH` or `sqlite` in older code is legacy. Baileys auth keys also live in MongoDB via [src/services/baileys_auth.js](src/services/baileys_auth.js) — do not switch back to the file-based `useMultiFileAuthState`.

### Configuration

[src/lib/config.js](src/lib/config.js) parses `process.env` through a Zod schema and exits in production if required secrets are missing. In dev it falls back to hardcoded defaults so the app boots without an `.env`. Add new config by extending the Zod schema **and** the exported `config` object — don't read `process.env` ad-hoc elsewhere (Redis/Mongo URIs are the existing exceptions).

### Security middleware order matters

In [src/index.js](src/index.js): helmet → cors → body parsers → cookie-parser → `sanitizeBody()` → CSRF (skipped only for `/api/v1/*`) → audit logging → routes. The `/api/v1/*` surface authenticates with `X-API-Key` (see [src/middleware/apiAuth.js](src/middleware/apiAuth.js)) and bypasses CSRF by design.

### Tests

Jest runs with ESM enabled via `node --experimental-vm-modules`. [tests/setup.js](tests/setup.js) sets `NODE_ENV=test` and dummy secrets before any module loads — do not import app code at the top of a test file in a way that triggers config validation before setup runs.
