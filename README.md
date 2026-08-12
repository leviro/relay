# WA Scheduler

A self-hosted WhatsApp scheduling dashboard for composing messages, managing
contacts and campaigns, and exposing a controlled REST API. The application
uses Baileys for WhatsApp connectivity, BullMQ for durable jobs, MongoDB for
application and session data, and Redis for queues and real-time events.

> [!IMPORTANT]
> This is an unofficial project and is not affiliated with WhatsApp or Meta.
> Use it only with recipients who have consented to receive messages, and follow
> all applicable laws and platform terms.

## Highlights

- React single-page dashboard with no-reload mutations and persistent dark mode
- Installable PWA shell with explicit updates, offline status, and mobile app shortcuts
- QR-based WhatsApp pairing with MongoDB-backed credentials
- Text, image, video, audio, document, album, channel, and status delivery
- Immediate, scheduled, and recurring jobs with queue-aware cancellation
- Contacts, local groups, WhatsApp groups, labels, channels, and campaigns
- CSV/XLSX contact imports and personalized template batches
- Message templates with categories you manage, and `{{name}}` /
  `{{first_name}}` / `{{phone}}` filled in from the recipient when sending
- API keys with expiry, usage limits, origin restrictions, and rate limits
- BullMQ retry/backoff, worker reconciliation, and graceful shutdown
- Live session, sync, queue, and validation updates through Socket.IO
- Docker Compose deployment with MongoDB and Redis included

## Architecture

```mermaid
flowchart LR
    Browser[React dashboard] -->|HTTP + Socket.IO| API[Express API]
    Client[External API client] -->|X-API-Key| API
    API --> Mongo[(MongoDB)]
    API -->|jobs + signed commands| Redis[(Redis / BullMQ)]
    Redis --> Worker[WhatsApp worker]
    Worker --> Mongo
    Worker --> WhatsApp[WhatsApp Web]
    Worker -->|events| Redis
    Redis -->|Pub/Sub| API
```

The recommended production topology runs the API and worker as separate
processes. `start:single` embeds the same worker runtime for smaller deployments
and local troubleshooting.

## Quick start with Docker

Requirements: Docker Engine with Docker Compose v2.

1. Create the environment file:

   ```bash
   cp .env.example .env
   ```

2. Generate two independent secrets and place them in `JWT_SECRET` and
   `SESSION_SECRET`:

   ```bash
   openssl rand -hex 32
   openssl rand -hex 32
   ```

3. Set a strong `ADMIN_PASSWORD` in `.env`, then start the stack:

   ```bash
   docker compose up -d --build
   docker compose ps
   ```

4. Open [http://localhost:3000](http://localhost:3000), sign in using the admin
   credentials from `.env`, open **Session**, and scan the QR code from
   WhatsApp's **Linked devices** screen.

Follow startup logs with:

```bash
docker compose logs -f api worker
```

Docker persists MongoDB, Redis, uploads, and logs in named volumes. Running
`docker compose down` keeps them; `docker compose down -v` permanently removes
them.

See [Deployment Guide](docs/DEPLOYMENT.md) for upgrades, backups, reverse proxy
configuration, and production hardening.

## Native installation

### Requirements

- Node.js 24 LTS recommended; Node.js 20 or newer is required
- MongoDB
- Redis
- FFmpeg and FFprobe for audio/video processing

### Setup

```bash
cp .env.example .env
npm ci
npm start
```

`npm start` builds the frontend and launches the API and worker together as
separate processes. Ensure `MONGODB_URI`, `REDIS_HOST`, and `REDIS_PORT` in
`.env` point to reachable services.

For a single-process installation:

```bash
npm run start:single
```

For development with file watching:

```bash
npm run dev
```

## Install as an app

WA Scheduler includes a web app manifest, maskable icons, and a service worker.
On Chromium browsers, use the footer's **Install app** action or the browser's
install control. On iPhone or iPad, open the site in Safari, choose **Share**,
then **Add to Home Screen**.

Installation requires HTTPS in production; `localhost` is allowed for local
testing. The application shell and static assets are cached, while API calls,
uploads, and Socket.IO traffic remain network-only. The dashboard therefore
opens cleanly when offline and shows connectivity status, but sending messages
or loading live data still requires the server.

### Sharing into WA Scheduler

Once installed, WA Scheduler appears in the operating system's share sheet.
Sharing a photo, a video, a document, a link or a piece of text from any other
app opens the **Shared with WA Scheduler** screen, which shows what arrived and
asks where it should go — **Compose a message**, with the files attached and
the text filled in, or **Save to the gallery**. Nothing is ever sent to anyone
automatically; the recipient is always chosen by hand afterwards.

Shared files stay on the device (in the browser's Cache Storage) until a
destination is picked, and are deleted as soon as they are used or after one
hour, whichever comes first. Each file is checked against the same size and
type limits the upload endpoints enforce, using its actual content rather than
the type the sending app claimed.

This is a Chromium feature (Android and desktop Chrome/Edge). Safari and
Firefox do not implement Web Share Target, so the app simply does not appear in
their share sheets — everything else works as before.

## Configuration

The complete template is in [.env.example](.env.example). These are the most
important values:

| Variable | Purpose | Typical value |
| --- | --- | --- |
| `PORT` | Container/application HTTP port | `3000` |
| `APP_PORT` | Host port used by Docker Compose | `3000` |
| `HOST` | Public dashboard origin allowed by production CORS | `https://scheduler.example.com` |
| `TRUST_PROXY` | Trusted reverse-proxy hops or CIDRs | `loopback, linklocal, uniquelocal` |
| `JWT_SECRET` | Signs login tokens; minimum 32 characters | Random secret |
| `SESSION_SECRET` | Signs cookies and worker commands; minimum 32 characters | Different random secret |
| `ADMIN_USERNAME` | Initial administrator username | `admin` |
| `ADMIN_PASSWORD` | Initial administrator password; minimum 8 characters | Strong unique password |
| `MONGODB_URI` | MongoDB connection URI | `mongodb://localhost:27017/wa-scheduler` |
| `REDIS_HOST` / `REDIS_PORT` | Redis connection | `localhost` / `6379` |
| `REDIS_PASSWORD` | Optional Redis password | Empty for the private Compose network |
| `WORKER_MODE` | `separate` or `single` | `separate` |
| `MAX_FILE_SIZE_MB` | Maximum uploaded file size | `50` |
| `LOG_LEVEL` | Pino log level | `info` |

`ADMIN_USERNAME` and `ADMIN_PASSWORD` create the first administrator only when
the database has no admin record. Later changes are managed from **Settings**.

## Common commands

| Command | Description |
| --- | --- |
| `npm run dev` | API and worker with Node file watching |
| `npm run build` | Build Tailwind CSS and the React application |
| `npm start` | Build and start separate API/worker processes |
| `npm run start:single` | Build and start one embedded process |
| `npm test -- --runInBand` | Run every Jest project (unit, integration, client) |
| `npm run test:unit` | Unit tests only — fast, external boundaries mocked |
| `npm run test:integration` | Against a real MongoDB and a real Redis |
| `npm run test:client` | React component tests (jsdom) |
| `npm run test:coverage` | Everything, with the coverage thresholds enforced |
| `npm run test:e2e` | Playwright, in a real browser, against the real server |
| `npm run lint` | Run Biome checks |
| `npm run complexity` | The per-file size/branch ratchet CI enforces |
| `docker compose up -d --build` | Build and start the complete container stack |
| `docker compose logs -f api worker` | Follow application logs |
| `docker compose down` | Stop containers while retaining data |

## Testing

Four layers, each answering something the others structurally cannot.

| Layer | What it runs against | What only it can catch |
| --- | --- | --- |
| **unit** | Mocked boundaries | Logic, in isolation, on every save |
| **integration** | A real `mongod` and a real `redis-server` | An index that does not enforce what the code assumes, an aggregation whose shape a stand-in was written to match, a BullMQ job id that collides |
| **client** | jsdom + Testing Library | A row that swallows its own buttons' clicks, a tab with a duplicated accessible name |
| **e2e** | The real server in Chromium | Whether the SPA sends back the CSRF token, whether the cookie survives a navigation, whether a page throws on the way in |

Both service layers start their own throwaway instances on kernel-assigned
ports, so a run can never touch a developer's own database — and everything
written to disk goes under a temporary `DATA_ROOT` that is removed afterwards.

**No WhatsApp account is involved, and none should be automated.** Baileys is
replaced at the module boundary with a socket that records what it was asked to
send, so `tests/whatsappSenders.test.js` can assert the actual payload — the
`mimetype`, the `ptt`, the `fileName`, the album's parent key — against real
service code. The E2E server runs with `WORKER_MODE=separate`, so it never
loads Baileys at all and every screen renders the disconnected state, which is
the state a fresh install is in anyway.

Requirements beyond `npm ci`: `redis-server` on `PATH` for the integration and
E2E layers (`mongod` is downloaded and cached by `mongodb-memory-server`), and
`npx playwright install chromium` for E2E.

### CI

`.github/workflows/ci.yml` runs on every pull request as four jobs — quality,
tests (a matrix over the three Jest projects), coverage, and build — plus an
end-to-end job. It has `permissions: contents: read` at the top level, uses
`pull_request` rather than `pull_request_target`, and references no secrets at
all.

### Releases

`.github/workflows/release.yml` builds the container image on a `v*` tag,
verifies the image it built (`scripts/docker-smoke.sh`, runnable by hand), and
publishes **that same image** to `ghcr.io` — one build, tagged and pushed, never
rebuilt at publish time. A `workflow_dispatch` run is the dry run: it builds and
verifies and publishes nothing.

[docs/RELEASING.md](docs/RELEASING.md) covers choosing a version, the dry run,
which tags appear, and how to identify the exact image a container is running.
No deployment is automated: the repository defines the topology but not a host,
so putting the image on a machine stays a deliberate act — see
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## REST API

Create an API key from **Dashboard → API Access**. The full key is displayed
only once. Pass it as `X-API-Key`:

```bash
curl --request POST http://localhost:3000/api/v1/messages/send \
  --header "X-API-Key: wask_your_key" \
  --header "Content-Type: application/json" \
  --data '{"to":"201001234567","message":"Hello from WA Scheduler"}'
```

Public endpoints:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/v1/messages/send` | Queue an immediate text or media message |
| `POST` | `/api/v1/messages/schedule` | Queue a scheduled or recurring message |
| `GET` | `/api/v1/messages/:jobId` | Read job state |
| `DELETE` | `/api/v1/messages/:jobId` | Cancel a pending/scheduled job |
| `GET` | `/api/v1/templates` | List API templates |
| `POST` | `/api/v1/templates/:id/send` | Render and queue a template |

Read the complete [API Reference](docs/API.md) or import the
[Postman collection](docs/WhatsApp_Scheduler_API.postman_collection.json).

### Health endpoints

Unauthenticated, for load balancers and container runtimes. They answer with
booleans only — never a connection string, a driver message or a version.

| Method | Endpoint | 200 when | Use it for |
| --- | --- | --- | --- |
| `GET` | `/health/live` | The process is running | Liveness / restart policy |
| `GET` | `/health/ready` | MongoDB and Redis both answer | Load balancer membership |
| `GET` | `/health/worker` | A worker sent a heartbeat in the last minute | Alerting |

`/health/live` deliberately checks nothing external: a liveness failure means
"restart me", and restarting cannot fix a database that is down. A dead worker
likewise fails only `/health/worker` — the dashboard is still worth serving, it
just cannot send anything.

## Documentation

- [User Guide](docs/USAGE.md) — pairing, contacts, compose, scheduling,
  mobile/PWA use, campaigns, and troubleshooting
- [Deployment Guide](docs/DEPLOYMENT.md) — Docker, native services, backups,
  upgrades, reverse proxies, and operations
- [API Reference](docs/API.md) — authentication, payloads, responses, and
  examples
- [Releasing](docs/RELEASING.md) — versioning, the dry run, cutting a tag, and
  identifying a published image
- [Changelog](CHANGELOG.md) — unreleased changes; there is no tagged release yet
- [Validated Audit](audit-report.md) — security and reliability review status

## Data and security

- WhatsApp credentials and application records are stored in MongoDB.
- BullMQ jobs and durable commands are stored in Redis.
- Uploaded media is stored under `uploads/` and may be required until a queued
  job completes.
- Production logs are written under `logs/` and emitted to container stdout.
  They roll daily or at 20 MB, keeping the last 14 files.
- Signing out changes the password, and changing the password ends every
  session everywhere — including any copy of the token somebody else took.
  **Settings → Security → Sign out on every device** does the same without a
  password change.
- Uploads are checked against their own leading bytes, not the type the client
  declared, and anything that is not an image, video or audio file is served
  with `Content-Disposition: attachment`.
- The Compose stack does not publish MongoDB or Redis ports to the host.
- Place production deployments behind HTTPS and never commit `.env` or API
  keys.
- Run exactly one WhatsApp worker per account/session. Multiple workers can
  compete for the same session and disconnect each other.

## Project layout

```text
client/                 React SPA source
public/                 Generated/static browser assets
src/controllers/        HTTP request handlers
src/models/             MongoDB models
src/queues/             BullMQ producers and worker commands
src/services/           Domain and WhatsApp services
src/workers/            Shared message/command worker runtime
tests/                  Jest regression tests
docs/                   User, deployment, and API documentation
Dockerfile              Multi-stage production image
compose.yaml            API, worker, MongoDB, and Redis stack
```

## License

Released under the [MIT License](LICENSE).
