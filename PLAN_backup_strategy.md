# Backup strategy for gallery/uploads/DB (deferred — start after PLAN_telegram_parity.md ships)

## Status: NOT STARTED — this is a plan for later, not a task in progress.

## Context

While reading the Docker setup for an unrelated reason, a real data-loss risk
turned up: the `Dockerfile` (there is no `docker-compose.yml` anywhere in this
repo or checked into git) never declares `VOLUME` for `/app/gallery` or
`/app/uploads`, and both directories are gitignored (`.gitignore:12,15`) —
they're pure container filesystem. Unless whoever runs this in production is
manually passing `-v` bind mounts for both paths (nothing in the repo
documents that they should), **any `docker build`/container recreate wipes
the saved media gallery and any in-flight upload**. MongoDB and Redis are
external services per `CLAUDE.md` (`MONGODB_URI`/`REDIS_HOST` env vars), so
message/campaign/contact *data* likely survives — but the actual media files
referenced by that data (gallery items, campaign media, avatars cached to
disk) do not, unless whatever hosts Mongo/Redis is itself backed up.

This means there are really two problems, not one:
1. **No durability at all today** — gallery/uploads aren't even persisted
   across a container recreate, backup or not.
2. **No off-site backup** — even once persisted (named volume / bind mount),
   a host disk failure loses everything.

The user asked specifically for an rclone → Google Drive backup. That solves
#2. #1 has to be fixed first or there's nothing durable to back up.

## Recommended approach (do this, in this order)

### Step 1 — Fix the root cause: persistent storage

Add a `docker-compose.yml` to the repo (none exists today) declaring named
volumes (or host bind mounts) for `gallery/` and `uploads/`, e.g.:

```yaml
services:
  app:
    build: .
    volumes:
      - gallery-data:/app/gallery
      - uploads-data:/app/uploads
    # ...
volumes:
  gallery-data:
  uploads-data:
```

If Mongo/Redis are also run via Docker (not confirmed — could be managed
externally), they need their own named volumes too. This alone survives
`docker build`/container recreation; it does not survive host disk loss.

### Step 2 — Off-site backup via rclone → Google Drive (what the user asked for)

- `rclone config` once, authorizing a Google Drive remote (interactive OAuth
  — the user does this themselves, not something to script credentials for).
- A scheduled job — either a cron entry on the host, or a small sidecar
  container in the same compose file running `rclone sync` on an interval —
  that:
  1. Runs `mongodump` against the app's Mongo URI to a local dir (captures
     Campaign/Contact/Template/etc. data, not just files).
  2. `rclone sync` that dump plus `gallery/` and `uploads/` to a Google Drive
     folder, e.g. `gdrive:wa-scheduler-backups/<date>/`.
  3. Prunes remote backups older than N days (`rclone delete` on old
     date-prefixed folders, or `--max-age` on a `rclone sync` variant) so
     Drive quota doesn't grow unbounded.
- Frequency: daily is almost certainly enough for gallery/uploads (they
  change slowly); Mongo data changes faster, but a daily dump is still a
  reasonable RPO for a self-hosted scheduler — hourly if the user wants
  tighter recovery, at the cost of more Drive API calls/quota.
- Failure handling: the backup job should alert (log at minimum; a webhook/
  Telegram-bot-to-self message is easy to add given this app already has a
  Telegram bot integration) if a scheduled run fails, so silent backup
  rot doesn't go unnoticed for months.

## Alternatives worth considering (not mutually exclusive with the above)

- **restic** instead of raw `rclone sync`: adds encryption at rest and
  content-addressed deduplication (only changed blocks get re-uploaded), and
  restic has a native `rclone` backend so it can still target Google Drive.
  More setup complexity than plain `rclone sync`, but meaningfully better
  storage efficiency and built-in encryption if the Drive account isn't
  otherwise trusted with plaintext media.
- **Object storage (Backblaze B2 / Cloudflare R2 / S3) instead of or in
  addition to Google Drive**: purpose-built for this, no OAuth-token-refresh
  fragility the way Drive's API can have, typically cheaper per GB than
  Drive at scale, and `rclone` supports all three with the same command
  shape — swapping the remote is a config change, not a rewrite. Worth it if
  backup volume grows large; overkill for a small personal gallery.
- **MongoDB Atlas (or any managed Mongo) automated backups**: if the Mongo
  instance ever moves to a managed provider, point-in-time backup comes
  built in for the database half of this problem, leaving only
  gallery/uploads for rclone to handle. Only relevant if/when Mongo hosting
  changes — not actionable with a self-hosted Mongo today.
- **Host-level rsync to a second disk or NAS**: zero cloud dependency, zero
  ongoing cost, but only protects against disk failure, not
  fire/theft/site-loss the way an off-site copy does. Reasonable as a *third*
  layer alongside cloud backup, not a replacement for it.
- **Litestream**: not applicable — it's for SQLite, and `CLAUDE.md` confirms
  the SQLite layer was already removed from this app in favor of MongoDB.

## When to pick this back up

After `PLAN_telegram_parity.md` ships. Flag to the user at that point rather
than starting automatically — writing a compose file and a scheduled backup
job touches how the app is deployed/run in production, which is exactly the
kind of "affects shared/running systems" change that should get an explicit
go-ahead first, not just a code change.
