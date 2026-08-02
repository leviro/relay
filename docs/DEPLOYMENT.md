# Deployment and Operations Guide

The supported production layout is one API process, one WhatsApp/BullMQ worker,
MongoDB, and Redis. The included Compose stack implements that topology.

## Prerequisites

- Docker Engine and Docker Compose v2, or Node.js 20+ with independently
  managed MongoDB/Redis
- At least 2 GB RAM for a small installation; media processing may require more
- Persistent storage for MongoDB, Redis, uploads, and logs
- Outbound HTTPS/WebSocket access to WhatsApp services
- A TLS reverse proxy for any internet-facing deployment

Node.js 24 LTS is used by the production image. The runtime also includes
FFmpeg/FFprobe for media conversion and `dumb-init` for correct signal handling.

## Docker Compose deployment

### Configure

```bash
cp .env.example .env
openssl rand -hex 32
openssl rand -hex 32
```

Place the generated values in `JWT_SECRET` and `SESSION_SECRET`. They must be
different and at least 32 characters. Also set:

```dotenv
NODE_ENV=production
APP_PORT=3000
HOST=http://localhost:3000
ADMIN_USERNAME=admin
ADMIN_PASSWORD=replace-with-a-long-unique-password
```

For a public installation, set `HOST` to the exact external origin, including
scheme and port when non-standard, such as
`https://scheduler.example.com`.

Compose overrides the service-discovery variables internally:

```dotenv
MONGODB_URI=mongodb://mongodb:27017/wa-scheduler
REDIS_HOST=redis
REDIS_PORT=6379
WORKER_MODE=separate
```

There is normally no need to change those values in `compose.yaml`.

### Start and verify

```bash
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 api worker
```

The API waits for MongoDB and Redis health checks. The worker uses the same
image but runs `src/worker.js`; its inherited HTTP health check is disabled.

The image runs as the unprivileged `node` user, drops Linux capabilities, and
uses a one-minute shutdown grace period so an active BullMQ job can finish.

### Services and storage

| Service | Published port | Persistent data |
| --- | --- | --- |
| `api` | `${APP_PORT:-3000}` | Shared uploads and logs |
| `worker` | None | Shared uploads and logs |
| `mongodb` | None | `mongodb` named volume |
| `redis` | None | `redis` named volume with AOF enabled |

The API and worker must share `uploads`; queued media paths refer to those files.
MongoDB stores WhatsApp credentials, contacts, templates, campaigns, users, and
job mirrors. Redis stores BullMQ jobs and durable commands.

### Build or inspect the image

```bash
docker build --tag wa-scheduler:local .
docker image inspect wa-scheduler:local
```

The multi-stage build installs development dependencies only in the build stage,
builds Tailwind and the Vite SPA, prunes development packages, and copies only
runtime files into the final image.

Baileys is pinned to `7.0.0-rc14` from npm. A small, guarded post-install script
reapplies this project's plaintext newsletter-media download support and fails
the install if the upstream target changes unexpectedly.

## Reverse proxy and HTTPS

Terminate TLS in nginx, Caddy, Traefik, or an equivalent proxy. The proxy must:

- Forward `Host`, `X-Forwarded-For`, and `X-Forwarded-Proto`
- Support HTTP/1.1 upgrades for Socket.IO
- Permit request bodies up to `MAX_FILE_SIZE_MB`
- Use timeouts long enough for large media uploads

HTTPS is also required for service-worker registration and PWA installation on
non-localhost origins. Keep `/sw.js`, `/manifest.webmanifest`, `/app/`,
`/css/`, and `/images/` publicly readable through the same origin. Do not route
`/sw.js` to a different CDN origin or narrow its scope; it intentionally
controls the root so client-side routes can use the cached application shell.

The service worker never caches `/api/`, `/uploads/`, or `/socket.io/`. When
shipping a caching-strategy change, increment `CACHE_VERSION` in
`public/sw.js`; users then receive the explicit **Update ready** prompt.

Example nginx location block:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    client_max_body_size 50m;
    proxy_read_timeout 120s;
}
```

Set `TRUST_PROXY` only to the actual proxy hop count or trusted CIDRs. An
overly broad value allows clients to spoof addresses used by rate limiting.

## Native process deployment

Install MongoDB, Redis, FFmpeg, and Node.js, then:

```bash
cp .env.example .env
npm ci
npm run build
```

Run the processes under systemd, supervisord, or another service manager:

```bash
WORKER_MODE=separate node src/index.js
WORKER_MODE=separate node src/worker.js
```

For a small installation, one process can host both roles:

```bash
WORKER_MODE=single node src/index.js
```

Do not launch `src/worker.js` alongside `WORKER_MODE=single`; that would create
two consumers and two WhatsApp connections.

## Backups

Back up MongoDB and uploads together so database media paths match the files.
Redis should also be retained when scheduled/pending jobs matter.

### MongoDB

```bash
docker compose exec -T mongodb \
  mongodump --archive --gzip --db wa-scheduler > wa-scheduler.mongodb.gz
```

Test restores in a separate environment. Restoring over a live production
database is destructive and should be performed only during a maintenance
window.

### Uploads

```bash
docker run --rm \
  --volume wa-scheduler_uploads:/source:ro \
  --volume "$PWD":/backup \
  alpine tar -czf /backup/wa-scheduler.uploads.tgz -C /source .
```

### Redis

Ask Redis to persist its current state, then archive the named volume while the
stack is stopped or quiescent:

```bash
docker compose exec redis redis-cli BGSAVE
docker compose stop api worker redis
```

Restart immediately after the backup:

```bash
docker compose start redis api worker
```

Never treat `docker compose down -v` as a routine cleanup command; it deletes
all named volumes.

## Upgrades

1. Back up MongoDB and uploads.
2. Review release notes and `.env.example` changes.
3. Pull the new source.
4. Rebuild and recreate application containers:

   ```bash
   docker compose build --pull
   docker compose up -d
   docker compose ps
   docker compose logs --tail=100 api worker
   ```

The worker drains its active message during graceful shutdown. Avoid forcing a
container kill unless it is genuinely stuck.

## Monitoring

At minimum, monitor:

- API container health and HTTP availability
- Worker restarts and WhatsApp connection state
- MongoDB/Redis health and disk usage
- Failed BullMQ jobs and campaign failure rate
- Upload/log volume capacity
- Repeated login failures and authentication audit events

Useful commands:

```bash
docker compose ps
docker compose logs --since=30m api worker
docker compose top
docker stats
```

## Scaling constraints

- Run exactly one worker for each WhatsApp account/session.
- Do not horizontally scale workers against the same MongoDB auth records.
- API replicas require deliberate Socket.IO routing and coordinated deployment;
  the provided Compose file intentionally runs one API replica.
- Campaign recipients are currently embedded in campaign documents. Very large
  campaigns should be split into smaller batches until that data model is
  migrated.

## Recovery checklist

If the application starts but cannot send:

1. Confirm MongoDB and Redis report healthy.
2. Confirm the worker is running and not restarting.
3. Open **Session** and inspect the connection state.
4. Review worker logs for authentication, media, or retry errors.
5. Confirm the uploads volume is mounted in both API and worker containers.
6. If WhatsApp explicitly logged the device out, pair again. Do not delete valid
   credentials merely to troubleshoot a temporary network outage.
