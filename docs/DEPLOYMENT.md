# Deployment and Operations Guide

The supported production layout is one API process, one WhatsApp/BullMQ worker,
MongoDB, and Redis. The included Compose stack implements that topology.

## Prerequisites

- Docker Engine and Docker Compose v2, or Node.js 24+ with independently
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
HOST=127.0.0.1
APP_BIND_ADDRESS=127.0.0.1
APP_BASE_URL=https://relay.example.com
ADMIN_USERNAME=admin
ADMIN_PASSWORD=replace-with-a-long-unique-password
```

`HOST` is the address the server binds to when no bind address is configured
— a hostname or IP, not a URL. `APP_BIND_ADDRESS` is the bind address that
actually takes effect: when set it wins over `HOST`, and when it is blank or
unset `HOST` is used instead, so an install that only ever set `HOST` needs
no change. In Docker Compose both are `0.0.0.0` inside the container (see
`compose.yaml`), and the published port is pinned to `APP_BIND_ADDRESS` on
the host, `127.0.0.1` by default — set `APP_BIND_ADDRESS` in `.env` to change
which host address the API is published on.
`APP_BASE_URL` is the exact public origin of the installation, including
scheme and port when non-standard. It must be a bare origin — no path, query,
fragment, or userinfo — so `https://relay.example.com/app` and
`https://relay.example.com/?x=1` are refused at startup; a lone trailing
slash is tolerated and stripped. The same bare-origin rule applies to
`EXTRA_ALLOWED_ORIGIN`. For a local-only installation, set
`APP_BASE_URL=http://localhost:3000`.

### Upgrading to this release

Upgrading an existing installation to this release needs no configuration
change beyond what follows — and no key rotation, no re-pairing, and no
re-registration:

- **`APP_BIND_ADDRESS` needs no change.** It is new, and its default is
  loopback-only (`127.0.0.1`): an install that never sets it keeps binding
  exactly where `HOST` already put it, because an unset `APP_BIND_ADDRESS`
  falls back to `HOST`. Set it only if you want the bind address and the
  hostname used for the public-origin fallback to differ — for example, to
  publish the Compose API on a LAN address while `HOST` stays `127.0.0.1`.
- **`HOST` semantics are unchanged.** It is still the bind address when
  `APP_BIND_ADDRESS` is unset, and it is still what the `APP_BASE_URL`
  fallback (`http://HOST:PORT`) is built from when `APP_BASE_URL` is not set.
- **`APP_BASE_URL` and `EXTRA_ALLOWED_ORIGIN` must now be bare origins.**
  Values that used to be accepted are refused at startup: a path
  (`https://relay.example.com/app`), a query
  (`https://relay.example.com/?x=1`), a fragment
  (`https://relay.example.com#top`), or userinfo
  (`https://user@relay.example.com`). Remove the extra part; a lone trailing
  slash (`https://relay.example.com/`) is still fine. If startup refuses with
  one of these names, that is the whole fix — the value, not the install, is
  wrong.
- **No key rotation.** No secret, key format, or encryption key changes in
  this release: `JWT_SECRET`, `SESSION_SECRET`, and
  `WA_SESSION_ENCRYPTION_KEY` keep their values, and the WhatsApp session
  keeps decrypting under whichever key is already in force. Do not rotate a
  key as part of this upgrade — rotating `SESSION_SECRET` while no dedicated
  WhatsApp key is set, or rotating the dedicated key, still forces a
  re-pair, exactly as before.

Compose overrides the service-discovery variables internally:

```dotenv
MONGODB_URI=mongodb://mongodb:27017/leviro-relay
REDIS_HOST=redis
REDIS_PORT=6379
WORKER_MODE=separate
```

There is normally no need to change those values in `compose.yaml`.

### Upgrading from a WA Scheduler installation (historical)

> This section is historical. It applies only to installations that ran
> the product under its earlier name, WA Scheduler. Fresh installs can
> skip it.

The database was renamed from `wa-scheduler` to `leviro-relay` with the
product. **Nothing migrates it automatically, and nothing deletes the old
one** — after the upgrade the application simply looks at a database that
does not exist yet and starts empty, while the previous data sits untouched
under its old name. That is deliberate: a rename that silently moved or
dropped a database would be the one operation in this upgrade you could
not undo.

If the old database holds anything worth keeping, copy it across once
before starting the new version:

```bash
# Inside the running MongoDB container, or against your own server.
mongodump   --db wa-scheduler --archive=/tmp/relay.archive
mongorestore --archive=/tmp/relay.archive \
             --nsFrom 'wa-scheduler.*' --nsTo 'leviro-relay.*'
```

Verify the copy before removing anything, then drop the old database by
hand when you are satisfied:

```bash
mongosh --quiet --eval 'db.getSiblingDB("leviro-relay").getCollectionNames()'
mongosh --quiet --eval 'db.getSiblingDB("wa-scheduler").dropDatabase()'
```

Two things are **not** carried over, and neither needs to be:

- **Every session is signed out once.** The JWT issuer changed with the
  product name and is verified, not merely signed, so tokens minted by the
  old version are rejected. Sign in again; nothing else is affected.
- **Redis is not migrated.** It holds queue state, not records. Any job still
  queued at the moment of the upgrade is re-armed from MongoDB by
  `reconcileBullMessageJobs` and `resyncAllSchedules()` on worker start-up,
  which is the same path a lost Redis already takes.

### Start and verify

```bash
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 api worker
```

The API waits for MongoDB and Redis health checks. The worker uses the same
image but runs `src/worker.js`; it serves no HTTP, so it answers a heartbeat
check (`scripts/worker-healthcheck.mjs`) against Redis instead of the image's
own `/health/ready` probe.

The image runs as the unprivileged `node` user, drops Linux capabilities, and
uses a one-minute shutdown grace period so an active BullMQ job can finish.

### Services and storage

| Service | Published port | Persistent data |
| --- | --- | --- |
| `api` | `${APP_BIND_ADDRESS:-127.0.0.1}:${APP_PORT:-3000}` (loopback by default) | `state` named volume at `/app/state` |
| `worker` | None | the same `state` volume, same path |
| `mongodb` | None | `mongodb` named volume |
| `redis` | None | `redis` named volume with AOF enabled |

**One volume holds everything the application writes**, mounted into both
containers at the same path. `DATA_ROOT=/app/state` is set in the image and
repeated in `compose.yaml`, and the app creates four directories beneath it at
start-up:

```
/app/state/data      runtime state (dev secrets, session scratch)
/app/state/uploads   transient media for queued and scheduled sends
/app/state/gallery   media the operator chose to keep, quota-bounded
/app/state/logs      rotated application logs
```

Sharing it is not a convenience. The API accepts an upload and the *worker*
sends it, so a queued media path has to resolve in both containers. Backups run
in the worker and read `gallery/`, which the API writes — mount them separately
and a backup archives an empty directory without erroring. And `gallery/` on no
volume at all is discarded by the next `--force-recreate`.

MongoDB stores WhatsApp credentials, contacts, templates, campaigns, users, and
job mirrors. Redis stores BullMQ jobs and durable commands.

The volume is a **named** volume rather than a bind mount for an ownership
reason. Docker initialises an empty named volume by copying the image's contents
*and their ownership* from the path it is mounted over; the Dockerfile creates
`/app/state` owned by `node`, so the volume arrives owned by uid 1000 and no
container needs root. A bind mount copies nothing — a host directory keeps its
own ownership — so if you replace it with `- ./state:/app/state`, run
`chown -R 1000:1000 ./state` on the host first. `src/lib/stateDirs.js` creates
each directory and proves it writable with a real write at boot, so a
misowned mount fails at start-up with the path and the uid named, rather than
hours later as a 500 on the first upload.

### Build or inspect the image

```bash
docker build --tag leviro-relay:local .
docker image inspect leviro-relay:local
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

### What a backup archive contains

The application's own backup feature (**Settings → Backups**) writes one
unencrypted `.tar.gz` per run: `manifest.json`, every MongoDB collection as
newline-delimited Extended JSON, and the `gallery/` files. Treat that archive
as a bearer bundle and protect it accordingly. It contains credential
ciphertext (the WhatsApp session, backup/webhook credentials and the Telegram
bot token are AES-256-GCM ciphertext, so they are unreadable without the
encryption secret — but they are decryptable by anyone who also holds that
secret), AdminUser Argon2id password hashes, ApiKey SHA-256 hashes, and the
audit log. Anyone holding the archive and the server's secrets holds the
accounts. Store archives encrypted at rest, behind access control that only
the operator has, and never in a shared bucket or a public location. Backup
archives are not encrypted by the application itself; archive-level
encryption (for example an opt-in passphrase) is a follow-up, not part of
this release. Restoring an archive also restores the ciphertext as-is, so a
restored install still needs the same encryption secret to use its stored
credentials.

### S3-compatible destinations and private endpoints

Backup destinations of type `s3` or `r2` are reached through the S3 client in
`src/services/storage/s3Client.js`, which works unchanged against AWS S3,
Cloudflare R2 and any S3-compatible service. The `endpoint` credential is
optional: without it the client uses `https://s3.<region>.amazonaws.com`.
An endpoint with no scheme defaults to `https:`; only `http:` and `https:`
are accepted, and redirects are never followed.

An endpoint that is — or resolves to — a private or loopback address is
refused by default. That is deliberate: a backup destination is
operator-configured, but a typo or a hostile DNS answer must not turn a
backup upload into a request against the operator's own network. A
self-hosted MinIO on `http://localhost:9000`, `10.x` or `192.168.x` is
nevertheless a legitimate deployment, so the refusal is per destination, not
global: set the destination credential `allowPrivateEndpoint` to `"true"` to
opt that one destination in. With the flag set, the private endpoint is used
as configured; without it, a private endpoint fails the connection test and
every backup run to that destination. The flag is stored with the
destination's credentials (encrypted at rest) and is visible in full in the
destination's credential hints, so it is auditable — never set it on a
destination whose endpoint you do not control.

### MongoDB

```bash
docker compose exec -T mongodb \
  mongodump --archive --gzip --db leviro-relay > leviro-relay.mongodb.gz
```

Test restores in a separate environment. Restoring over a live production
database is destructive and should be performed only during a maintenance
window.

### Application state

One volume, so one archive — `uploads/`, `gallery/`, `data/` and `logs/`
together:

```bash
docker run --rm \
  --volume leviro-relay_state:/source:ro \
  --volume "$PWD":/backup \
  alpine tar -czf /backup/leviro-relay.state.tgz -C /source .
```

`gallery/` is the part whose loss is visible: it holds media the operator chose
to keep. The application's own backup feature archives it alongside the database
(**Settings → Backups**); this is the volume-level equivalent for an operator who
would rather not depend on it.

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

1. Back up MongoDB and the `state` volume.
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
- `state` volume capacity (uploads, gallery and logs share it)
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
- Campaign recipients live in their own collection (`CampaignRecipient`) and
  are written, read and queued in chunks of 500, so a 5,000-recipient campaign
  is ten `addBulk` calls rather than one 16 MB document. `migrateEmbeddedRecipients()`
  moves what older installations wrote and runs at start-up in both processes.

## Recovery checklist

If the application starts but cannot send:

1. Confirm MongoDB and Redis report healthy.
2. Confirm the worker is running and not restarting.
3. Open **Session** and inspect the connection state.
4. Review worker logs for authentication, media, or retry errors.
5. Confirm the `state` volume is mounted at `/app/state` in **both** the API and
   the worker (`docker compose config --volumes`, then
   `docker compose exec worker ls /app/state`). A worker that cannot see the
   API's `uploads/` fails every media job with a missing file.
6. If WhatsApp explicitly logged the device out, pair again. Do not delete valid
   credentials merely to troubleshoot a temporary network outage.


## Continuous delivery

> **Status: pending merge — nothing described in this section has been
> published yet.** The workflows and the release process below are implemented
> in this branch and awaiting merge; no `v*` tag has been cut, no image has
> been published to GHCR, and no GitHub Release object exists. Cutting the
> `v1.0.0` tag needs owner approval.

`.github/workflows/release.yml` builds the container image on a `v*` tag,
verifies it against a real MongoDB and a real Redis, and publishes it to this
repository's own registry at `ghcr.io/<owner>/<repo>`. It authenticates with
the built-in `GITHUB_TOKEN`; no secret is created, stored or referenced, and
`packages: write` is raised on that one job rather than at the workflow level.

A `workflow_dispatch` run does everything except publish, which is the dry run
to use before tagging.

[RELEASING.md](RELEASING.md) is the operator-facing half: how to choose
PATCH/MINOR/MAJOR, how to run the dry run, how to cut a tag, which image tags
appear, and how to identify the exact image a container is running.

### Why the automation stops at a published image

The topology is defined — `compose.yaml` describes the four services — but the
*host* is not. There is no inventory, no orchestrator and no environment
definition anywhere in this repository, and a workflow written against a
guessed one is worse than no workflow: it either names secrets nobody has set,
so it fails on every run until somebody disables it, or it succeeds against
something unintended. Both look like a deployment in the Actions tab.

So the artefact is built and verified here, and putting it on a machine stays a
deliberate act.

### Verification before publish

`scripts/docker-smoke.sh` is the verification, and it is a script rather than
inline workflow YAML so that it can be run by hand:

```bash
docker build --tag leviro-relay:local .
./scripts/docker-smoke.sh leviro-relay:local
```

It runs the image against a real `mongo:8.0` and `redis:8.2-alpine` — not a
`--version` check — and waits for `/health/ready`, which is the endpoint that
fails when a dependency is unreachable. It then checks the parts of the storage
design that cannot be read off the Dockerfile: that the container is not root,
that a named volume mounted over `/app/state` arrives owned by the app's user,
that all four `DATA_ROOT` directories are writable, that an **authenticated**
upload lands on the volume, and that the file both outlives the container and is
visible to a second container sharing the volume — the API/worker relationship,
tested rather than assumed. Its credentials are generated per run with
`openssl`, used for under a minute, and never echoed or stored. No WhatsApp
account is involved.

**The image that is published is the image that passed.** The workflow builds
once, records the image ID, and publishes with `docker tag` plus `docker push`
— never a second `docker build`, because two builds are two artefacts and only
one of them was tested. The ID is re-checked after the smoke test and again per
tag before each push.

### Adding a deploy step

Add a second job to `release.yml`, after `image`:

```yaml
  deploy:
    needs: image
    if: startsWith(github.ref, 'refs/tags/v')
    runs-on: ubuntu-latest
    # A GitHub Environment, not a bare repository secret. It is what gives you
    # a required reviewer, a deployment history, and secrets only this job can
    # read.
    environment: production
    permissions:
      contents: read      # and nothing more
    steps:
      - name: Deploy
        run: <the one command your target needs>
        env:
          DEPLOY_CREDENTIAL: ${{ secrets.DEPLOY_CREDENTIAL }}
```

Four things it needs, whichever target you pick:

1. **A GitHub Environment with a required reviewer.** This is the difference
   between a tag pushed by mistake and a deployment performed by mistake.
2. **A credential scoped to deploying and nothing else** — not a personal
   access token, not one that can also push to this repository. `GITHUB_TOKEN`
   is read-only in every job here except the one that publishes the image, and
   a deploy credential should be no broader.
3. **A rollback that does not need the workflow.** Images are tagged by semver
   *and* by commit sha, so the previous version is always addressable by name:
   change the tag in `compose.yaml` and `docker compose up -d`.
4. **A migration answer.** The two migrations that exist
   (`migrateEmbeddedRecipients`, `migratePlaintextRecords`) are idempotent and
   run at start-up, so a rolling deploy is safe today. A migration added later
   should be checked against a deploy that briefly runs two versions.

For this stack specifically, the deploy is: point `compose.yaml`'s `image:` at
the published tag instead of `leviro-relay:local`, then on the host

```bash
docker compose pull && docker compose up -d
```

What the repository cannot supply is *which* host and *what credential reaches
it*. Those are the only two missing pieces.

### What must be set on the target

`.env.example` is the complete list. Four are worth repeating because getting
them wrong fails quietly:

- **`APP_BASE_URL`** is the CORS allowlist, the Socket.IO origin guard, the
  Google Drive OAuth redirect and the FCM click target. Three of those four
  fail silently when it is wrong.
- **`SESSION_SECRET`** is what the stored WhatsApp credentials are encrypted
  under unless `WA_SESSION_ENCRYPTION_KEY` is set. Rotating it without that key
  forces a re-pair.
- **`TRUST_PROXY`** must match the real hop count. Unset behind a proxy, every
  client looks like the proxy and the login limiter counts them as one account.
- **`DATA_ROOT`** relocates `data/`, `uploads/`, `gallery/` and `logs/` onto one
  volume, and the Compose stack sets it to `/app/state`. Mount that single
  directory rather than the four individually: separate mounts give the API and
  the worker separate views of files they both need, and any directory left
  unmounted lives on the container's writable layer and is discarded on
  recreation.

`gallery/` is the one whose loss is visible: it holds media the operator chose
to keep, deliberately outside `uploads/` so the send-path cleanup cannot reach
it. Back it up with MongoDB.
