#!/usr/bin/env bash
#
# Prove the container image works before anything publishes it.
#
#   ./scripts/docker-smoke.sh [image]      # default: leviro-relay:local
#
# `.github/workflows/release.yml` runs this against the image it has just
# built, and publishes only if it exits 0. It is a script rather than forty
# lines of YAML for two reasons: a release workflow can only be exercised by
# tagging a release, and an operator can run this by hand on any machine with
# Docker.
#
# What it asserts, and why each one is here rather than assumed:
#
#   1. The image starts against a real MongoDB and a real Redis and reports
#      `/health/ready`. Not `--version`, and not `/` — the latter is the SPA's
#      static shell, which Express serves off disk with no database and no
#      queue, so a container whose MongoDB had gone away reported healthy while
#      every request 500'd.
#   2. It runs as a non-root user. `USER node` in a Dockerfile is one line away
#      from being lost in a rebase, and nothing else notices.
#   3. A **named volume mounted over `/app/state` arrives owned by that user.**
#      This is the one claim in the whole storage design that cannot be read
#      off the Dockerfile: Docker initialises an empty named volume by copying
#      the image's contents *and their ownership* from the path it is mounted
#      over, so it holds only because `/app/state` exists in the image owned by
#      `node`. Create the volume over a path the image does not have and it
#      arrives owned by root, and nothing in this repository would say so.
#   4. All four `DATA_ROOT` directories exist and are writable by that user.
#   5. An **authenticated upload** lands in `/app/state/gallery` on the volume.
#      The layers above prove the mount is writable; this proves the running
#      application writes *there*, through its own code, with its own auth in
#      front of it.
#   6. The file **survives the container being destroyed and recreated**, and
#      is visible to a **second container** sharing the volume. Those are the
#      two properties `compose.yaml` depends on and neither is observable from
#      one container's lifetime: the API writes the gallery and the worker's
#      backup reads it.
#
# Nothing here relaxes the image's security posture. `NODE_ENV=production`
# throughout, so the session and CSRF cookies keep `Secure`; the cookies are
# replayed from the response headers rather than from curl's jar, because curl
# correctly refuses to send a `Secure` cookie over plain HTTP. The credentials
# are generated per run, used by one container for under a minute, and never
# echoed.
#
# No WhatsApp account is involved and none is needed: nothing here connects.

set -euo pipefail

IMAGE="${1:-leviro-relay:local}"
NET=wa-smoke
APP=wa-smoke-app
MONGO=wa-smoke-mongo
REDIS=wa-smoke-redis
VOLUME=wa-smoke-state
PORT="${SMOKE_PORT:-3111}"
BASE="http://127.0.0.1:${PORT}"
SPA_HEADER="X-Requested-With: leviro-relay-spa"

WORK="$(mktemp -d)"
trap cleanup EXIT

cleanup() {
  local status=$?
  if [ "$status" -ne 0 ]; then
    echo "--- application log (last 200 lines) ---"
    docker logs --tail 200 "$APP" 2>&1 || true
  fi
  # Idempotent teardown. A GitHub-hosted runner is destroyed after the job but
  # a self-hosted one is not, and a leftover container or volume from an
  # interrupted run makes every later run fail on a name collision — which
  # reads as "the image is broken".
  docker rm -f "$APP" "$MONGO" "$REDIS" >/dev/null 2>&1 || true
  docker volume rm -f "$VOLUME" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -rf "$WORK"
  return $status
}

step() { printf '\n=== %s\n' "$1"; }
fail() { printf '\nFAILED: %s\n' "$1" >&2; exit 1; }

# --------------------------------------------------------------------------
step "Starting MongoDB and Redis"

# Same idempotent cleanup up front, for a runner that kept the previous run's
# containers because it was cancelled rather than completed.
docker rm -f "$APP" "$MONGO" "$REDIS" >/dev/null 2>&1 || true
docker volume rm -f "$VOLUME" >/dev/null 2>&1 || true
docker network rm "$NET" >/dev/null 2>&1 || true

docker network create "$NET" >/dev/null
docker volume create "$VOLUME" >/dev/null
docker run -d --name "$MONGO" --network "$NET" mongo:8.0 >/dev/null
docker run -d --name "$REDIS" --network "$NET" redis:8.2-alpine >/dev/null

# Wait for the dependencies *before* the app, not alongside it: a failed
# `connectMongoDB()` exits the process at start-up, so a race here would report
# the image as broken.
for _ in $(seq 1 60); do
  if docker exec "$MONGO" mongosh --quiet --eval 'db.runCommand({ping:1})' >/dev/null 2>&1 &&
    docker exec "$REDIS" redis-cli ping >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

# --------------------------------------------------------------------------
step "Starting the image with a state volume at /app/state"

ADMIN_USER="smoke-$(openssl rand -hex 4)"
ADMIN_PASS="$(openssl rand -base64 24)"

docker run -d --name "$APP" --network "$NET" \
  --publish "127.0.0.1:${PORT}:3000" \
  --volume "${VOLUME}:/app/state" \
  --env NODE_ENV=production \
  --env HOST=0.0.0.0 \
  --env "APP_BASE_URL=${BASE}" \
  --env DATA_ROOT=/app/state \
  --env "MONGODB_URI=mongodb://${MONGO}:27017/leviro-relay" \
  --env "REDIS_HOST=${REDIS}" \
  --env WORKER_MODE=single \
  --env "JWT_SECRET=$(openssl rand -hex 32)" \
  --env "SESSION_SECRET=$(openssl rand -hex 32)" \
  --env "ADMIN_USERNAME=${ADMIN_USER}" \
  --env "ADMIN_PASSWORD=${ADMIN_PASS}" \
  "$IMAGE" >/dev/null

# --------------------------------------------------------------------------
step "Waiting for /health/ready"

ready=""
for attempt in $(seq 1 90); do
  if curl -fsS "${BASE}/health/ready" >/dev/null 2>&1; then
    echo "ready after ${attempt}s"
    ready=yes
    break
  fi
  # A container that exited is never going to answer; say so now rather than
  # after another eighty seconds of silence.
  if [ "$(docker inspect -f '{{.State.Running}}' "$APP" 2>/dev/null)" != "true" ]; then
    fail "the container exited before reporting ready"
  fi
  sleep 1
done
[ -n "$ready" ] || fail "the image never reported ready"

# --------------------------------------------------------------------------
step "Checking the runtime user and the volume's ownership"

uid="$(docker exec "$APP" id -u)"
[ "$uid" != "0" ] || fail "the container is running as root"
echo "running as uid ${uid} ($(docker exec "$APP" id -un))"

# The claim the whole named-volume design rests on. If this reports 0, the
# volume arrived owned by root and every write below would fail — which is the
# failure mode this repository documents and must therefore be able to detect.
owner="$(docker exec "$APP" stat -c '%u' /app/state)"
[ "$owner" = "$uid" ] ||
  fail "the state volume is owned by uid ${owner}, not by the app's uid ${uid}"

# --------------------------------------------------------------------------
step "Checking the four DATA_ROOT directories"

# `src/lib/stateDirs.js` creates these at boot and probes each with a real
# write, so a ready container has already proven this once. Asserting it here
# as well is what makes a regression in *that* module visible: drop the probe
# and readiness alone would still pass.
docker exec "$APP" sh -c '
  set -e
  for dir in data uploads gallery logs; do
    test -d "/app/state/$dir" || { echo "missing: $dir"; exit 1; }
    touch "/app/state/$dir/.smoke-probe"
    rm -f "/app/state/$dir/.smoke-probe"
  done
' || fail "the DATA_ROOT directories are not all present and writable"
echo "data, uploads, gallery and logs are present and writable"

# --------------------------------------------------------------------------
step "Uploading a file through the authenticated API"

# A one-pixel PNG with a real signature — uploads are checked against their
# leading bytes, not against the declared content type.
printf '%s' \
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' |
  base64 -d >"${WORK}/pixel.png"

# The CSRF pair. `/api/auth/csrf` sets `_csrf` (httpOnly) and `XSRF-TOKEN`
# (readable by the SPA); the second is what travels back in the header.
curl -fsS -D "${WORK}/csrf.h" -H "$SPA_HEADER" -o /dev/null "${BASE}/api/auth/csrf" ||
  fail "could not reach /api/auth/csrf"

cookie_value() {
  # The value of the named cookie from a response's headers, anchored to the
  # start of the `Set-Cookie` line because the cookie's own `name=value` is
  # always its first attribute — matching it anywhere would let an attribute
  # inside another cookie's value win.
  #
  # Read from the headers rather than from a cookie jar because these cookies
  # are `Secure` under NODE_ENV=production and curl — correctly — will not
  # replay a `Secure` cookie over plain HTTP. The server keeps every one of its
  # protections; only the client is not a browser.
  # `tr -d '\r'` first: header lines end CRLF, and a cookie with no attributes
  # after it would otherwise carry the carriage return into its value.
  tr -d '\r' <"$1" | sed -n "s/^[Ss]et-[Cc]ookie: *${2}=\([^;]*\).*/\1/p" | tail -n 1
}

# `|| true`, or `pipefail` turns "no such cookie" into a bare exit rather than
# the message below.
csrf_cookie="$(cookie_value "${WORK}/csrf.h" _csrf || true)"
csrf_token="$(cookie_value "${WORK}/csrf.h" XSRF-TOKEN || true)"
[ -n "$csrf_cookie" ] && [ -n "$csrf_token" ] || fail "no CSRF token was issued"

# Written to a file rather than interpolated into the command line: an argument
# is visible in `ps` to every other process on the machine.
printf '{"username":"%s","password":"%s"}' "$ADMIN_USER" "$ADMIN_PASS" \
  >"${WORK}/login.req.json"

login_status="$(curl -sS -D "${WORK}/login.h" -o "${WORK}/login.res.json" \
  -w '%{http_code}' \
  -X POST "${BASE}/api/auth/login" \
  -H "$SPA_HEADER" \
  -H 'Content-Type: application/json' \
  -H "Cookie: _csrf=${csrf_cookie}" \
  -H "X-CSRF-Token: ${csrf_token}" \
  --data-binary "@${WORK}/login.req.json")"
rm -f "${WORK}/login.req.json"
[ "$login_status" = "200" ] || fail "login answered ${login_status}, expected 200"

auth_cookie="$(cookie_value "${WORK}/login.h" auth_token || true)"
[ -n "$auth_cookie" ] || fail "login succeeded but issued no session cookie"

upload_status="$(curl -sS -o "${WORK}/upload.json" -w '%{http_code}' \
  -X POST "${BASE}/api/gallery" \
  -H "$SPA_HEADER" \
  -H "Cookie: _csrf=${csrf_cookie}; auth_token=${auth_cookie}" \
  -H "X-CSRF-Token: ${csrf_token}" \
  -F "media=@${WORK}/pixel.png;type=image/png")"
[ "$upload_status" = "200" ] || {
  cat "${WORK}/upload.json" >&2
  fail "the gallery upload answered ${upload_status}, expected 200"
}

# The bytes, on the volume, written by the application rather than by a shell.
stored="$(docker exec "$APP" sh -c 'ls -1 /app/state/gallery | head -n 1')"
[ -n "$stored" ] || fail "the upload succeeded but /app/state/gallery is empty"
echo "stored as ${stored}"

# And the app serves it back to the same session.
listed="$(curl -sS -o /dev/null -w '%{http_code}' "${BASE}/api/gallery" \
  -H "$SPA_HEADER" \
  -H "Cookie: _csrf=${csrf_cookie}; auth_token=${auth_cookie}")"
[ "$listed" = "200" ] || fail "listing the gallery answered ${listed}, expected 200"

# --------------------------------------------------------------------------
step "Checking the file outlives the container and is visible to a second one"

# The API writes the gallery; the worker runs the backups. In `compose.yaml`
# those are two containers over one volume, so a file only one of them can see
# is a backup that silently archives nothing.
docker run --rm --volume "${VOLUME}:/app/state" --entrypoint sh "$IMAGE" \
  -c "test -f /app/state/gallery/${stored}" ||
  fail "a second container sharing the volume cannot see the uploaded file"

# And a recreation — `docker compose up -d --force-recreate`, or any upgrade —
# must not discard it. This is what `gallery/` on the container's writable
# layer used to do.
docker rm -f "$APP" >/dev/null
docker run --rm --volume "${VOLUME}:/app/state" --entrypoint sh "$IMAGE" \
  -c "test -f /app/state/gallery/${stored}" ||
  fail "the uploaded file did not survive the container being recreated"

printf '\nAll checks passed for %s\n' "$IMAGE"
