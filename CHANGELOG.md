# Changelog

Notable changes, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the versions are
[SemVer](https://semver.org) — see [docs/RELEASING.md](docs/RELEASING.md) for
how a version is chosen and what a release publishes.

The first tagged release, [v1.0.0](https://github.com/leviro/relay/releases/tag/v1.0.0),
marked the end of commercial development and published Relay under the MIT
license.

Add an entry in the same pull request as the change.

## [Unreleased]

## [1.1.2] - 2026-12-29

### Security

- The Telegram two-factor password is encrypted before it goes into the worker
  command queue. It used to stay in Redis as plain text with the finished job.
- `/docs` applies its rate limiter on the router mount, and the gallery upload
  checks that the uploaded files are an array.

### Changed

- Dependency updates, including pino, mongodb, BullMQ, cron-parser and
  protobufjs. Bind-address and origin helpers moved to `serverAddress.js`.
- The PM2 worker restarts at 1 GB of memory.

### Fixed

- Trimming status audio no longer overwrites its own input, and a trimmed
  status video gets a proper output path when the file has no extension.

## [1.1.1] - 2026-12-07

### Added

- Windows x64 checks for the production frontend, Argon2id, and the Baileys
  patch, plus a Redis candidate check for durable BullMQ jobs.

### Changed

- Baileys 7.1.0. The newsletter plaintext download patch still applies, and
  the socket still opens on its own. `autoConnect: false` is not used.

### Fixed

- Settings shows the release or source build version and the installed versions
  of Baileys and Express.
- A manual release workflow run stays a dry run, including a run dispatched
  against a tag.

## [1.1.0] - 2026-12-07

### Added

- The official Leviro Relay brand: one vector master for the mark, the stacked
  wordmark, monochrome lockups, favicons, PWA tiles, and social artwork, with
  shared Electric Blue, Cyan, and Dark Navy tokens. Status colors, saved
  themes, and existing layouts stay.
- A Windows launcher, `windows/Start Relay.cmd`, that starts the published
  image under Docker Desktop. In this tag the launcher is still pinned to the
  v1.0.1 image digest. The digest of 1.1.0 does not exist until this release
  is built.

### Changed

- Express 5.3.0, concurrently 10.1.0, file-type 22.3.0, and the
  runtime-patches dependency group.

### Security

- Upload, spreadsheet, and cleanup reads stay inside the uploads directory.
- Telegram API calls are sent only when the URL origin is
  `https://api.telegram.org`.
- MongoDB filters take a string before it is used as a query value. A gallery
  title has to be a string. Google Drive query literals escape backslashes and
  then quotes.
- An empty CORS allowlist allows loopback and private-LAN origins only. The
  dashboard shares a ceiling of 1,000 requests a minute. The test suite skips
  that ceiling.
- `glob` and `minimatch` are overridden to patched releases. That closes the
  development-only advisories left open in 1.0.1.
- Login passwords stay argon2id. An API key is still looked up by SHA-256 of
  the high-entropy token, and a worker command is still HMAC-SHA256. Those
  two are not stored password hashes.

## [1.0.1] - 2026-12-05

### Changed

- CSV and XLSX imports for contacts and bulk templates now use `csv-parse`
  and `read-excel-file`, respectively. CSV phone numbers remain text, and XLSX
  imports read the first worksheet and use saved formula results.

### Fixed

- Improved delivery lease handling and post-delivery finalization for WhatsApp,
  Telegram, and campaigns. Telegram rate-limit retries honor `retry_after`.
- Improved upload handling, media caching, and sign-in throttling. Added request
  correlation IDs to logs and queue jobs.
- WhatsApp closed every connection with 405. The socket announced the version
  `fetchLatestBaileysVersion` reads from Baileys' GitHub repository, which is
  the bundled `2.3000.1043857760` that WhatsApp has retired. The version is now
  read from `web.whatsapp.com/sw.js` through the connection's proxy agent,
  reused for one hour, and falls back to the last fetched one. `postinstall`
  also runs `scripts/patch-baileys-version.mjs`, which writes the current
  version into Baileys' bundled default.

### Security

- `npm audit fix`: cross-spawn 7.1.2 (critical) and eslint 10.16.0. Production
  dependencies report no advisories. 18 moderate ones remain in jest 30.5.2's
  glob/minimatch chain (development only); npm's only offer is a downgrade to
  jest 30.4.2.

## [1.0.0] - 2026-11-30

### Added

- `docs/RELEASING.md`, and this file. The version model, the dry run, what each
  published tag means, and how to identify the exact image that is running.
- `scripts/docker-smoke.sh`: the container image's verification, runnable by
  hand. Starts the image against a real MongoDB and Redis with a state volume
  mounted at `DATA_ROOT`, signs in, uploads a file through the authenticated
  API, and checks that it lands on the volume, outlives the container and is
  visible to a second container sharing it.
- `src/lib/stateDirs.js`: the four `DATA_ROOT` directories are created at
  start-up and each proven writable with a real write, so a state volume that
  arrived owned by the wrong user fails at boot with the path and the uid
  named — rather than as a 500 on the first upload, hours later.

### Fixed

- `GET /uploads/*` served from the code tree instead of `config.uploadsDir`, so
  with `DATA_ROOT` set every uploaded file answered 404 from the URL the app
  itself hands out.
- The public API's uploads were written to a working-directory-relative
  `uploads/` while the worker read `DATA_ROOT`. The job queued, the worker ran,
  and the file was not there.
- `POST /api/v1/messages/schedule` had no upload middleware, so a multipart
  request — which `docs/API.md` documents as supported — left the body unparsed
  and answered 500.
- Compose reset the Telegram identity to "Bot" after every successful send. On
  an installation with only the personal account linked, that left the form
  addressed to an account that is not connected, recoverable only by reloading.
- A refused contact-group membership change reported success. `api()` resolves
  with the `Response` for a 400 and a 500, so the rollback only ever ran on a
  dropped connection; the pane moved the contact, said "Member added", and
  disagreed with the server until the next reload undid it. A refused group
  *deletion* said nothing at all.
- The remove-member button's accessible name read "Remove {Sara Ahmed} from
  this group": the catalogue entry used `{{name}}` where the interpolator takes
  `{name}`.
- The E2E server leaked its temporary `DATA_ROOT` into `/tmp` on every run,
  because Playwright SIGKILLs the web server's process group by default.

### Changed

- The Compose stack keeps all application state on **one** named volume shared
  by the API and the worker at `/app/state`. It previously mounted `uploads/`
  and `logs/` separately and per container, leaving `gallery/` and `data/` on
  the container's writable layer — discarded on recreation, and invisible to
  the container that runs the backups.
- The release workflow builds **once** and publishes the image it verified.
  It previously rebuilt at publish time, so the artefact that shipped was not
  the artefact that passed the smoke test.
- Licensed under the MIT License (Copyright (c) 2026 Leviro). The previous
  `LICENSE` placeholder granted no rights of any kind and `package.json`
  declared `license: UNLICENSED`.
- Node.js engines floor raised from `>=20.19.0` to `>=24`, matching the Node
  24 runtime CI and the container image already used.
- CI and release workflows now run on `ubuntu-latest` GitHub-hosted runners
  instead of the `[self-hosted, scaleway-ci]` runners, which a public
  repository cannot use. The
  release workflow now sets up Node 24 explicitly
  with `actions/setup-node` before running any `node` command.
- `LICENSE`, `THIRD_PARTY_NOTICES.txt` and `LICENSES/` are now copied into
  the final runtime image, so the distribution ships the licence texts it is
  required to reproduce.

### Removed

- `docs:dev` and `docs:build` npm scripts: they referenced a Docusaurus site
  (`docs/package.json`) that does not exist.
- `.codex/config.toml`: developer-specific MCP configuration containing an
  absolute local path and the old `wa-scheduler` database name.
- `.claude/settings.json`: machine-specific permissions settings.
- Four manual live-WhatsApp probe scripts (`scripts/test-channel-send.js`,
  `scripts/test-newsletter-upload.js`, `scripts/test-service-album.js`,
  `scripts/test-service-channel.js`): they sent against a real WhatsApp
  account and were referenced by no npm script.
