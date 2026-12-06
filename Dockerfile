# syntax=docker/dockerfile:1.7

ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build

ENV NODE_ENV=development \
    NPM_CONFIG_UPDATE_NOTIFIER=false

WORKDIR /app

# Native fallbacks are required by argon2 and a few optional performance
# dependencies when a prebuilt binary is unavailable for the target platform.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY scripts/apply-baileys-patch.mjs ./scripts/apply-baileys-patch.mjs
COPY scripts/patch-baileys-version.mjs ./scripts/patch-baileys-version.mjs

RUN --mount=type=cache,target=/root/.npm npm ci

COPY client ./client
COPY public ./public
COPY src ./src
COPY vite.config.js ./vite.config.js

ARG RELAY_BUILD_VERSION
RUN npm run build \
    && npm prune --omit=dev \
    && npm cache clean --force

FROM ${NODE_IMAGE} AS runtime

LABEL org.opencontainers.image.title="Leviro Relay" \
      org.opencontainers.image.description="Self-hosted messaging automation platform for WhatsApp and Telegram" \
      org.opencontainers.image.vendor="Leviro" \
      org.opencontainers.image.source="https://github.com/leviro/relay"

ENV NODE_ENV=production \
    # All interfaces: Docker's published port forwards to the container's own
    # address, so a loopback bind would make the API unreachable through it.
    # Host exposure is governed by the port mapping (pinned to
    # APP_BIND_ADDRESS, 127.0.0.1 by default, in compose.yaml), not by this
    # bind. Bare-metal installs keep the loopback-only default from
    # src/lib/config.js instead.
    HOST=0.0.0.0 \
    APP_BIND_ADDRESS=0.0.0.0 \
    PORT=3000 \
    WORKER_MODE=single

WORKDIR /app

# ffmpeg/ffprobe power audio and video processing — `lib/audioConverter.js`
# shells out to them for voice notes, and they are what makes a non-MP4 clip
# usable. dumb-init forwards signals so the API and worker can drain their
# queues during container shutdown.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates dumb-init ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# Fails the build rather than the first voice note if a future edit to the
# line above drops ffmpeg: outside Docker the app degrades gracefully when it
# is missing, so nothing else would notice until production did.
RUN ffmpeg -version > /dev/null && ffprobe -version > /dev/null

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
# Licence notices are a distribution obligation (Apache-2.0 texts for the
# self-hosted emoji data): they must ship in the runtime image, not just in
# the repository. See THIRD_PARTY_NOTICES.txt / LICENSES/.
COPY --chown=node:node LICENSE THIRD_PARTY_NOTICES.txt ./
COPY --chown=node:node LICENSES ./LICENSES
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/public ./public
# The worker container's health check. It runs as its own process, so it has
# to exist in the image rather than being reachable over HTTP.
COPY --chown=node:node scripts/worker-healthcheck.mjs ./scripts/worker-healthcheck.mjs

# One state root, and the reason it is one.
#
# `DATA_ROOT` relocates all four writable directories together. Mounting them
# individually — `uploads:/app/uploads`, `logs:/app/logs` — is what compose.yaml
# used to do, and it left `gallery/` and `data/` on the container's writable
# layer: gone on recreation, and invisible to the *other* container. That last
# part is the sharp edge, because the API writes the gallery and the worker
# runs the backups, so a backup archived whatever the worker's own empty
# directory happened to contain.
#
# **The ownership here is load-bearing, not decoration.** Docker initialises an
# empty named volume by copying the image's contents *and their ownership* from
# the path it is mounted over. Because `/app/state` exists in this layer owned
# by `node`, a fresh `state:` volume arrives owned by `node` and the container
# never needs root. Create the volume over a path that does *not* exist in the
# image and it arrives owned by root, and a non-root process cannot write to it.
#
# A **bind** mount is different: it does not copy anything, so a host directory
# has to be chowned to the container's uid (1000 for `node`) on the host. The
# app says so by name — see `src/lib/stateDirs.js`, which probes each directory
# with a real write at boot rather than letting the first upload discover it.
ENV DATA_ROOT=/app/state
RUN mkdir -p /app/state/data /app/state/uploads/templates \
             /app/state/gallery /app/state/logs \
    && chown -R node:node /app/state \
    && chmod -R 700 /app/state

USER node

EXPOSE 3000

# `/health/ready`, not `/`. The latter is the SPA's static HTML shell, which
# Express serves off disk with no MongoDB, no Redis and no worker — so a
# container whose database had gone away reported healthy while every request
# 500'd. This one pings both dependencies.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health/ready').then((response) => { if (!response.ok) process.exit(1); }).catch(() => process.exit(1));"

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "src/index.js"]
