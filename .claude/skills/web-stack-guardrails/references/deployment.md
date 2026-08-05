# Deployment

**[MUST] Ask which target before generating any deployment artifact.** The three below have incompatible assumptions — a Dockerfile is useless on shared hosting, a PM2 ecosystem file is meaningless in a container, and shared hosting can't run a worker process at all. Never guess; the user specifies.

| Target | You get | You don't get |
|---|---|---|
| **PM2 + nginx (VPS)** | long-lived processes, workers, cron, websockets, root | managed scaling, automatic rollback |
| **Shared hosting (cPanel/Passenger)** | a Node app behind Apache/LiteSpeed | background workers, long-lived connections, PM2, root, often no Redis |
| **Docker** | reproducible image, orchestration | anything you didn't put in the image; a filesystem that persists |

## Contents
- [Universal](#universal)
- [PM2 + nginx (+ Cloudflare)](#pm2--nginx--cloudflare)
- [Shared hosting](#shared-hosting)
- [Docker](#docker)
- [Migrations and rollback](#migrations-and-rollback)
- [Backups](#backups)

---

## Universal

Regardless of target:

- **[MUST] `NODE_ENV=production`.** It changes Express view caching, React's build, error verbosity, and dependency behavior. Forgetting it is a measurable performance and security difference.
- **[MUST]** Graceful `SIGTERM` handling (see `node-express.md`). Every target sends SIGTERM; every target SIGKILLs after a timeout.
- **[MUST]** A `/health` endpoint that is cheap and unauthenticated, and a `/ready` that actually checks dependencies. See `observability.md`.
- **[MUST]** Secrets from the environment, never from a file in the repo or baked into an artifact.
- **[SHOULD]** Build once, deploy the same artifact everywhere. Rebuilding per environment means you tested something other than what you shipped.
- Log to stdout and let the platform handle rotation and collection, rather than writing files from the app.

## PM2 + nginx (+ Cloudflare)

### PM2

**[MUST]** An `ecosystem.config.js` committed to the repo — `pm2 start app.js` typed by hand is not reproducible and gets lost on server rebuild.

```js
module.exports = {
  apps: [
    {
      name: 'api',
      script: './dist/server.js',
      instances: Number(process.env.WEB_CONCURRENCY ?? 1),  // see note below
      exec_mode: 'cluster',
      max_memory_restart: '500M',
      kill_timeout: 10000,         // must exceed your drain time
      wait_ready: true,            // wait for process.send('ready')
      listen_timeout: 10000,
      env_production: { NODE_ENV: 'production' },
    },
    {
      name: 'worker',
      script: './dist/worker.js',
      instances: 2,
      exec_mode: 'fork',           // workers usually should NOT be clustered
      kill_timeout: 60000,         // long enough for the longest job
    },
  ],
};
```

**[MUST] `pm2 reload`, not `pm2 restart`.** `restart` kills everything and brings it back — a visible outage on every deploy. `reload` cycles instances one at a time with zero downtime, but **only works in cluster mode** and **only if the app handles SIGTERM properly**. `pm2 reload` on a fork-mode app is just a restart with extra steps.

**[MUST] `wait_ready` + `process.send('ready')`.** Without it PM2 considers the process up the instant it spawns and starts routing traffic — before the DB connection, migrations check, or cache warm has finished. Emit ready only once the server is genuinely accepting requests:

```js
// Connect dependencies FIRST, then listen, then signal ready.
await connectDatabase();
await connectRedis();
await assertMigrationsApplied();

server.listen(PORT, () => {
  process.send?.('ready');       // only now is the process genuinely serving
});
```

Signalling ready from inside `listen()` without the awaits above is the same bug in a different place — the socket is open but the first requests hit an app with no database.

Other PM2 specifics:

- **[MUST]** `pm2 save` + `pm2 startup` or nothing comes back after a server reboot. This is the single most common "the site is down and I don't know why" cause on a VPS.
- **[CONTEXTUAL] `instances: 'max'` is a poor default on a small VPS.** Each process opens its own Mongo and Redis pools and carries its own heap, so 'max' on a 4-core 2GB box can mean four processes × (pool + heap) and an OOM under load. Start at 1, raise deliberately with a benchmark, and make it an environment variable so it differs per server.
- **[CONTEXTUAL]** Cluster mode means N processes. Anything assuming a single process breaks: in-memory sessions, in-memory rate limiters, in-memory caches, `node-cron`, and in-memory socket.io state. All of those need Redis. If the app can't be made stateless, run `instances: 1`.
- Don't cluster the worker process — BullMQ concurrency handles parallelism, and N clustered workers each with concurrency 10 is 10N, which you probably didn't intend.
- `max_memory_restart` is a leak band-aid, not a fix. If it fires regularly, find the leak.
- `pm2 logs` is for debugging; install `pm2-logrotate` or the disk fills. This kills more small VPS deployments than any bug.
- `pm2 monit` and `pm2 describe <app>` before assuming the app is the problem.

### nginx

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;

    # WebSocket upgrade — omitted by default, and socket.io silently
    # falls back to polling (or breaks) without these two lines
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";

    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    proxy_read_timeout 60s;      # default 60s kills long uploads
    proxy_send_timeout 60s;
}

# Buffering stays ON globally — it is what lets nginx free the upstream
# connection early on normal responses. Disable it only where you stream.
location /api/stream/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_buffering off;         # SSE / token streaming / long-poll only
    proxy_read_timeout 300s;
    proxy_set_header Connection '';
}

client_max_body_size 20M;        # default is 1M — the real cause of most "413" upload failures
```

- **[MUST]** `client_max_body_size` must be **at least** what the app's multer/body limit allows, or nginx rejects the upload before the app ever sees it and the error is opaque.
- **[MUST]** Long-running requests (exports, SSE, websockets) need `proxy_read_timeout` raised, and streaming responses additionally need `proxy_buffering off` — **scoped to those routes**, not globally. Turning buffering off site-wide makes nginx hold an upstream connection open for the whole response on every normal request, which is the opposite of what you want.
- Serve static assets from nginx directly rather than through Node — `location /static { alias ...; expires 1y; }`.
- gzip/brotli at the nginx layer, not in the app.
- Rate limiting at nginx (`limit_req_zone`) as a cheap first layer in front of the app's own.
- TLS via certbot with auto-renewal, and **verify the renewal timer actually runs** (`systemctl list-timers`). An expired certificate on a Sunday is the classic.
- Test config with `nginx -t` before `reload`, always.

### Cloudflare

- **[MUST]** Behind Cloudflare, `$remote_addr` is Cloudflare, not the user. Configure `ngx_http_realip_module` with Cloudflare's published IP ranges and `real_ip_header CF-Connecting-IP`, then set Express's `trust proxy` to match the resulting hop count. Getting this wrong means IP rate limiting counts the whole internet as one client — or, worse, lets clients forge their IP.
- Cloudflare IP ranges change; refresh them on a schedule rather than pasting once.
- **[MUST]** Lock the origin down to Cloudflare IPs at the firewall, or attackers bypass Cloudflare entirely by hitting the origin IP directly — which they will find in DNS history, certificate transparency logs, or an email header.
- SSL mode **Full (strict)**, not Flexible. Flexible means Cloudflare→origin is plaintext, and it causes infinite redirect loops with app-level HTTPS redirects.
- Cloudflare caches by URL; authenticated pages need `Cache-Control: private, no-store` or one user's page gets served to another. Cache rules that ignore cookies are how this happens.
- Cloudflare's own timeouts (100s on free plans) cap long requests regardless of nginx config. Long jobs go to a queue, not a long request.
- Turn off Rocket Loader / auto-minify for app routes; they break inline scripts and nonce-based CSP.

## Shared hosting

**[CONTEXTUAL]** cPanel + Passenger (or LiteSpeed) is a real constraint set, not a lesser VPS:

- **No long-lived background processes.** No BullMQ worker, no `node-cron` in-process, no websocket server that survives. Scheduled work goes through cPanel's cron calling a URL or a CLI script that exits. Queue work either goes to an external worker (a small VPS, a serverless function) or is done synchronously.
- **The app is started and stopped by the host**, often idling out after inactivity. Startup time matters, and in-memory caches are worthless.
- **[MUST]** Node version is whatever the host offers — check it before choosing a framework version. Many shared hosts lag badly.
- The entry point is usually fixed (`app.js` at the app root) and Passenger provides the port; don't hardcode one.
- Set `NODE_ENV=production` in the cPanel environment variables UI, not in a `.env` that may not be read.
- **[MUST]** File system may be read-only or non-persistent in places, and it's shared. Uploads go to object storage (S3/R2/Bunny), not to a local `uploads/` folder. Never write logs to a path that fills the account quota.
- No Redis usually — sessions go to the database, rate limiting goes to the database or the host's own, and caching is minimal.
- `npm install` runs on the host with limited memory; a heavy build (Next.js, large bundlers) frequently OOMs. Build locally or in CI, upload the artifact.
- **[SHOULD]** If the project genuinely needs workers, websockets, or Redis, say plainly that shared hosting is the wrong target rather than engineering around it. A €5 VPS removes every constraint above.

## Docker

- **[SHOULD]** Multi-stage: build in one stage, copy only artifacts plus production dependencies into a slim runtime stage.
- **[SHOULD]** Layer order by change frequency — copy `package.json` + lockfile and install *before* copying source, so a code change doesn't reinstall dependencies.
- **[MUST]** Run as a **non-root user** (`USER node`). The default is root, and that turns a container escape into a host compromise.
- `npm ci --omit=dev` in the final stage; `--ignore-scripts` where the build allows.
- **[MUST]** `.dockerignore` with `node_modules`, `.git`, `.env`, `dist` — otherwise the build context is huge and secrets end up in layers.
- **[MUST]** Never `COPY .env` or use build args for secrets. Image layers are readable by anyone who can pull the image, and build args show in the history. Use runtime environment or a secret mount.
- **[MUST] PID 1 doesn't get default signal handling.** `CMD ["node", "server.js"]` in exec form makes Node PID 1 — which is fine *if* you handle SIGTERM, and broken if you don't (the container gets SIGKILLed after the grace period, dropping in-flight requests). `CMD npm start` (shell form) is worse: npm doesn't forward signals, so SIGTERM never reaches Node at all. Use exec form, and add `--init` or `tini` if you need proper zombie reaping.
- Pin base images to a digest or at least a minor (`node:24.5-alpine`), not `node:latest`.
- `HEALTHCHECK` pointing at `/health`.
- One process per container. A container running the API and the worker together can't be scaled or restarted independently.
- Set memory limits **and** tell Node about them (`--max-old-space-size`), or the container OOM-kills while V8 still thinks it has headroom.
- Alpine uses musl, which has caused real issues with native modules (`bcrypt`, `sharp`, `canvas`) and DNS resolution. `-slim` on Debian is the safer default when native modules are involved.
- Don't persist anything to the container filesystem — volumes or object storage.

## Migrations and rollback

**[MUST]** Migrations run as a **deploy step**, not on app boot. `migrationsRun: true` with N instances starting simultaneously means N concurrent migrations, and you get a partially-applied schema and a lock timeout.

The safe sequence:

1. **Migrate** — additive only (add a column/index/collection). Never drop or rename in the same deploy as the code change.
2. **Deploy** the code, which can read both the old and new shape.
3. **Backfill** as a background job if needed.
4. **Cleanup** — drop the old column in a *later* deploy, once nothing reads it.

This is what makes rollback possible: if step 2 fails, the old code still works against the new schema. A migration that drops a column in the same deploy makes rollback impossible without a restore.

Other rules:
- **[MUST]** Never `synchronize: true` (TypeORM) or `autoIndex: true` (Mongoose) in production.
- Review generated migrations before committing — a "rename" is often emitted as drop+add, which loses data.
- Index builds on large collections should be `background`/concurrent, and ideally run in a maintenance window, not inline with a deploy.
- **[SHOULD]** Have a rehearsed rollback: the previous artifact, the command to switch to it, and a known answer for "what about the schema". `pm2 reload` to a previous release directory, or a previous image tag.
- Deploy to staging with a copy of production-shaped data first. Migrations that work on 100 rows fail on 10 million.

## Backups

- **[MUST]** Automated, scheduled, off the same machine. A backup on the same VPS is not a backup.
- **[MUST] Test the restore.** A backup that has never been restored is a hypothesis, not a backup — the recurring failure modes are wrong format, missing indexes, a lost encryption key, and a job that has been silently writing empty files for months. Do a restore drill on a schedule and write down how long it actually takes.
- Retention with at least one weekly and one monthly point, because ransomware and bad migrations are often discovered days later.
- Back up uploads/object storage too, not just the database.
- Encrypt backups at rest, and store the key somewhere other than the backup.
- Know your RPO and RTO — "how much data can we lose" and "how long can we be down" — before choosing a schedule, and say them out loud to the client.
