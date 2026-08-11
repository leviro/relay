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

RUN --mount=type=cache,target=/root/.npm npm ci

COPY client ./client
COPY public ./public
COPY src ./src
COPY vite.config.js ./vite.config.js

RUN npm run build \
    && npm prune --omit=dev \
    && npm cache clean --force

FROM ${NODE_IMAGE} AS runtime

LABEL org.opencontainers.image.title="WA Scheduler" \
      org.opencontainers.image.description="WhatsApp scheduling dashboard and BullMQ worker" \
      org.opencontainers.image.source="https://github.com/Abdodiab2005/wa-scheduler"

ENV NODE_ENV=production \
    HOST=localhost \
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
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/public ./public
# The worker container's health check. It runs as its own process, so it has
# to exist in the image rather than being reachable over HTTP.
COPY --chown=node:node scripts/worker-healthcheck.mjs ./scripts/worker-healthcheck.mjs

# Every directory the app writes to, created up front and owned by the user it
# runs as.
#
# `gallery/` and `data/` were missing, and `/app` itself is owned by root — so
# the first gallery upload in a container hit `mkdir` on a directory it could
# not create, inside a parent it could not write. `gallery/` in particular is
# the media an operator chose to keep, and it is deliberately outside
# `uploads/` so the send-path cleanup can never reach it.
#
# `DATA_ROOT` moves all four onto a mounted volume; these are where they land
# when it is unset, which is what a plain `docker run` does. A volume mounted
# over one of them arrives owned by root on most runtimes, so mount `DATA_ROOT`
# as a whole and let the app create the four beneath it, or chown the mount.
RUN mkdir -p /app/logs /app/uploads/templates /app/gallery /app/data \
    && chown -R node:node /app/logs /app/uploads /app/gallery /app/data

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
