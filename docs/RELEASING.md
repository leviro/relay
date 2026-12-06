# Releasing

The Release workflow publishes a container image at `ghcr.io/<owner>/<repo>`
when a push creates a `v*` tag. The [official v1.0.1 release][current-release]
and the matching `ghcr.io/leviro/relay:1.0.1` image are available.

The next release that adds the standalone Windows installer is planned as
`v1.1.0`. [Windows release readiness](WINDOWS-RELEASE.md) records the dependency
and validation blockers for that milestone.

**No deployment happens.** `.github/workflows/release.yml` builds, verifies and
publishes an image. It does not put it on a machine, and there is no host, no
inventory and no deploy credential anywhere in this repository. See
[DEPLOYMENT.md](DEPLOYMENT.md) § Continuous delivery for what a deploy step
would need and where it would go.

## Choosing the number

Versions are [SemVer](https://semver.org): `vMAJOR.MINOR.PATCH`.

**PATCH** — `v1.4.2` → `v1.4.3`

- Bug fixes with no change to how the app is called or configured.
- Internal refactors, performance work, dependency bumps.
- Security fixes that do not change an interface.

**MINOR** — `v1.4.3` → `v1.5.0`

- New features, new pages, new UI capabilities.
- New API endpoints or new optional fields on existing ones.
- A new integration (a new storage destination, a new notification channel).
- New optional configuration. Optional is the operative word: an existing
  `.env` must keep working untouched.

**MAJOR** — `v1.5.0` → `v2.0.0`

- A breaking change to `/api/v1` — a removed endpoint, a removed or renamed
  response field, a parameter that becomes required, a changed status code.
- A configuration change an existing install must act on: a removed variable, a
  variable that becomes required, a changed default that alters behaviour.
- A storage change that is not backward compatible — a migration that cannot be
  rolled back, a data layout an older version cannot read.
- A change of behaviour an operator would be surprised by after an upgrade they
  read as routine.

Two judgements worth stating, because they come up:

- **Webhook event names are a public contract.** Renaming one is MAJOR;
  `src/events/webhookEvents.js` says so. `CHANNELS` in `src/events/channels.js`
  is internal and can be renamed freely.
- **A new required environment variable is MAJOR even if the code is
  backward compatible**, because the upgrade fails on start-up for everyone who
  does not read the notes first.

Prereleases use a suffix: `v2.0.0-rc.1`. They publish, and they are treated
conservatively — see the tag table below.

## Where the version lives

**The git tag is the source of truth.** `v1.4.3` *is* the release; the workflow
reads the version from `GITHUB_REF` and from nowhere else.

`package.json`'s `version` field is **not** read by the release pipeline. It is
npm metadata and is not published to npm — this repository is an application,
not a package. Keeping it in step with the latest tag is a good convention and
the workflow prints a warning when it drifts, but a mismatch does not fail a
release: the artefact is correct either way, and refusing to ship over a stale
field nothing reads would be the wrong trade.

If you want them in step, bump `package.json` in the commit you are about to
tag:

```bash
npm version 1.4.3 --no-git-tag-version
git commit -am "release: 1.4.3"
```

## The dry run

Before tagging anything, run the workflow by hand:

**Actions → Release → Run workflow**, on the branch you intend to tag.

It builds the image and runs the full verification, and then stops. Nothing is
published, no tag is created, no release is created and nothing is deployed —
the registry login step is skipped entirely, so the runner has no credential
with which to publish even by accident. The job summary states plainly that it
was a dry run and gives the verified image ID on success. A manual dispatch
against a tag also stays a dry run.

The same verification can be run locally, and is worth doing when changing the
Dockerfile or anything about the state layout:

```bash
docker build --tag leviro-relay:local .
./scripts/docker-smoke.sh leviro-relay:local
```

That script needs Docker and nothing else. It starts a real MongoDB and a real
Redis, runs the image against them with a state volume mounted at `DATA_ROOT`,
signs in, uploads a file through the authenticated API, and checks that the file
lands on the volume, outlives the container, and is visible to a second
container sharing it. No WhatsApp account is involved.

## Cutting a real release

```bash
git checkout main
git pull
git tag -a v1.4.3 -m "1.4.3"
git push origin v1.4.3
```

The tag push starts the workflow. Watch it in the Actions tab; the job summary
is the record of what shipped.

## What gets published

One image, and several names for it:

| Tag | When |
| --- | --- |
| `1.4.3` | Always — the exact version. |
| `sha-<full commit sha>` | Always. Unambiguous, and independent of the version. |
| `1.4` | Stable releases only. A prerelease must not take over a minor line people track. |
| `latest` | Stable releases that are the **highest** version in the repository. |

`latest` is deliberately conservative. It moves only when the release being
published is a stable version and no higher stable tag exists — so publishing a
`v1.4.9` backport after `v2.0.0` has shipped does *not* drag `latest` backwards
for everyone who has not pinned. A prerelease never becomes `latest`, and never
becomes `1.4` either.

Existing [GitHub Releases](https://github.com/leviro/relay/releases) have been
created separately from the image-publishing job.

## Identifying the exact image

Every tag above names one image, and the workflow proves it: the image ID is
recorded immediately after the build, checked again after the smoke test, and
checked once more per tag before each push. The publish step is `docker tag`
plus `docker push` — never a second `docker build` — because two builds are two
artefacts and only one of them was tested.

The job summary prints the **published digest**, which is the only identifier
that cannot be moved:

```bash
docker pull ghcr.io/<owner>/<repo>@sha256:<digest>
```

To find it later, from any machine that can reach the registry:

```bash
docker buildx imagetools inspect ghcr.io/<owner>/<repo>:1.4.3
```

To find out what a running container is:

```bash
docker inspect --format '{{.Image}} {{index .Config.Labels "org.opencontainers.image.source"}}' <container>
```

For a deployment worth reproducing exactly, pin `compose.yaml`'s `image:` to a
digest rather than to a tag. A tag can be repointed; a digest cannot.

One trade-off is worth knowing about: because the image is published from the
local daemon rather than pushed by Buildx, it carries **no provenance or SBOM
attestation**. Buildx can only attach those to an image it pushes itself, and
the alternative arrangement — push first, verify the pushed digest, then retag
— writes to the registry before the verification and cannot be dry-run.
`.github/workflows/release.yml` documents the choice where it is made.

## Rolling back

Every release stays addressable, so a rollback needs nothing from this
workflow: point `compose.yaml` at the previous version (by digest, ideally) and
`docker compose up -d`. Do not delete or retag a published version to undo it —
publish a new PATCH instead. A tag that changes meaning is worse than a bad
release, because every report about it afterwards is ambiguous.

## Changelog

[CHANGELOG.md](../CHANGELOG.md) has an `Unreleased` section. Add a line to it
in the same pull request as the change, and move the section under a version
heading when you tag.

[current-release]: https://github.com/leviro/relay/releases/tag/v1.0.1
