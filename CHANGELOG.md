# Changelog

Notable changes, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the versions are
[SemVer](https://semver.org) — see [docs/RELEASING.md](docs/RELEASING.md) for
how a version is chosen and what a release publishes.

> **1.0.0 is the planned first tagged release of this project.** No `v*`
> tag has been cut, no artefact has been published, and no GitHub Release
> object exists; cutting the release is pending owner approval. No `v*` tag
> existed before it, so there is no earlier release history to record above
> it. The section below starts from the day this file was added rather than
> attempting to reconstruct what came before it; the git history is the
> authority for anything earlier. This is the open-source sunset release:
> commercial development is discontinued and the project is released under
> the MIT licence with no active maintenance.

Add an entry in the same pull request as the change.

## [Unreleased]

### Fixed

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

## [1.0.0] - 2026-11-29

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
  the artefact that passed the smoke test. No image has been published yet:
  the workflow is implemented in this branch and pending merge, and cutting
  `v1.0.0` needs owner approval.
- Licensed under the MIT License (Copyright (c) 2026 Leviro). The previous
  `LICENSE` placeholder granted no rights of any kind and `package.json`
  declared `license: UNLICENSED`.
- Node.js engines floor raised from `>=20.19.0` to `>=24`, matching the Node
  24 runtime CI and the container image already used.
- CI and release workflows now run on `ubuntu-latest` GitHub-hosted runners
  instead of the `[self-hosted, scaleway-ci]` runners, which a public
  repository cannot use. The migration is implemented in this branch and
  pending merge; `main` still runs on `[self-hosted, scaleway-ci]`. The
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
