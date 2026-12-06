# Native Windows release readiness

**The proposed v1.1.0 Windows installer is blocked.** MongoDB 8.0 Community
lists Windows 11 and Windows Server 2022 x64 as supported Windows platforms.
Relay's requested Windows 10 x64 target therefore cannot use an upstream-supported
local MongoDB 8 installation. The Windows target or the database requirement
needs a maintainer decision. The [Windows Docker launcher](../windows/README.md)
uses the published Linux container image with Docker Desktop.

## Redis qualification

Relay's production lockfile uses BullMQ 6.0.9 and ioredis 6.1.1. BullMQ
uses Lua, sorted sets and blocking operations for jobs and leases, and Redis
Streams for queue events. Relay also uses Redis Pub/Sub between the worker and
API. The datastore must keep delayed jobs and recurring schedules through a
restart, reject unauthenticated commands, and run with `noeviction` and AOF
persistence.

| Candidate | Outcome |
| --- | --- |
| [Memurai Enterprise][memurai] | Redis's official native Windows partner offers a production edition that requires a license file. Relay has no confirmed redistribution agreement or approved provisioning flow. Developer Edition prohibits production use. |
| [Microsoft Garnet][garnet] | Native Windows build with Lua and Pub/Sub, but its compatibility table lists `XADD` and `XREAD` as unsupported. BullMQ requires both. |
| [Valkey][valkey] | Upstream has no supported native Windows build. Its Windows development instructions use WSL. |
| [tporadowski/redis][tporadowski] | Recent Redis 8.10 native-port source is available, but the latest tagged Windows release distributes Redis 5.0.14.1 from 2022. The newer port still needs release provenance, security maintenance and a Windows qualification run. |
| [zkteco-home/redis-windows][zkteco] | The 8.12.0 tree contains Windows executables, a config file, and notices. It lacks the server source and build inputs needed to reproduce those executables. Redistribution terms for the complete payload and Windows compatibility are unverified. |
| [redis-windows/redis-windows][redis-win] | Publishes current Cygwin/MSYS2 builds and directs production deployments to Linux. The wrapper's Apache license only covers the wrapper project. |

Run the compatibility check on a disposable candidate configured to listen on
`127.0.0.1` with a test password, `appendonly yes`, and
`maxmemory-policy noeviction`. Set `REDIS_PORT` and `REDIS_PASSWORD` in the
process environment and run these commands with the application's lockfile
dependencies installed on the test runner.

```powershell
$runId = [guid]::NewGuid().ToString('N')
node scripts/check-redis-compatibility.mjs seed $runId
# Restart the candidate service with the same data directory, then wait for readiness.
node scripts/check-redis-compatibility.mjs verify $runId
```

The check tests an unauthenticated connection, AOF and eviction policy, ioredis
Pub/Sub, and real BullMQ delayed processing, retries, stream events, and
scheduled state after restart. The Linux Redis 8.2 reference run is a baseline.
Qualification also requires clean-client Windows evidence and a documented
process for receiving and distributing security fixes.

## Dependency and lifecycle review

- **MongoDB 8.0.** The vendor's Community distribution is under SSPL.
  Prefer pinned, integrity-checked provisioning from the vendor if allowed
  by its terms. A redistributed payload needs the license, matching source,
  and any applicable installation information.
- **Redis.** Redis 8 is offered under AGPLv3, RSALv2, or SSPLv1. The terms of
  the selected port and bundled runtime must be checked separately. Use
  production Memurai only with documented rights for the intended delivery.
- **Node.js, Argon2id, and Baileys.** Build and prune on Windows x64. Include
  the Node license and notices, preserve the deterministic Baileys newsletter
  patch, and record the result of the WhatsApp version patch. That second
  patch falls back to the bundled version if it cannot fetch WhatsApp Web.
  The Windows CI job checks the production bundle and loads Argon2id and
  patched Baileys from a path with spaces and Arabic characters.
- **FFmpeg and FFprobe.** Verify the exact x64 build, its enabled codecs,
  license texts and corresponding source. FFmpeg's default license is LGPL,
  while optional components can change the distribution terms. Relay calls
  both executables using argument arrays through `spawn`. Prove media
  conversion and probing with Unicode paths under the service identity.
- **Process and file handling.** The API and worker entry points are
  `node src/index.js` and `node src/worker.js`, with
  `WORKER_MODE=separate` supplied in their environments. The existing
  graceful shutdown hooks handle SIGINT and SIGTERM. The Windows service
  wrapper must prove that SCM stop and reboot invoke those shutdown paths or
  an equivalent drain path. Use `DATA_ROOT` for writable app storage and
  provide the restricted service identity a writable temp directory for
  local backup staging.
- **Fresh install and upgrade.** Put immutable app files in Program Files
  and persistent state under ProgramData with restrictive ACLs. Use separate
  least-privilege service identities, loopback binds, authenticated database
  instances, independent secrets, and a protected first-login process.
  Existing secrets, encrypted sessions, schedules, and databases must survive
  upgrades. Validate port conflicts, interrupted installs, and rollback.
  Default uninstall must preserve data and require explicit opt-in to erase it.

## Release checks

Produce `Leviro-Relay-Setup-v{version}-windows-x64.exe` with a pinned Inno
Setup compiler. If signing is configured, sign before testing and hashing.
Record the signature status, SHA-256, size, versions, source URLs, licenses,
and provenance for each dependency. Test that same installer on clean Windows
clients without Docker, WSL, or a preinstalled application runtime.

Exercise interactive and silent installation, login, API and worker
readiness, queue processing and restart persistence, media conversion, backup
creation, service failure recovery, reboot and shutdown, data-preserving
upgrade and uninstall, and explicit data removal. Include space and Unicode
paths and port collisions. A Windows Server CI runtime check does not establish
these client installer results.

The release should publish the tested installer, `SHA256SUMS.txt`, dependency
manifest and notices alongside the smoke-tested GHCR image only after all
checks pass. Keep manual dispatches publish-free and preserve the version,
commit-SHA, stable minor, and stable latest image tags.

[MongoDB 8.0 Windows support][mongo-win] · [MongoDB SSPL][mongo-license] · [Redis licensing][redis-license] · [FFmpeg licensing guidance][ffmpeg]

[mongo-win]: https://www.mongodb.com/docs/v8.0/tutorial/install-mongodb-on-windows/#platform-support
[mongo-license]: https://www.mongodb.com/legal/licensing/server-side-public-license
[redis-license]: https://redis.io/legal/licenses/
[memurai]: https://docs.memurai.com/en/config-license
[garnet]: https://microsoft.github.io/garnet/docs/commands/api-compatibility
[valkey]: https://valkey.io/topics/installation/
[tporadowski]: https://github.com/tporadowski/redis
[zkteco]: https://github.com/zkteco-home/redis-windows/releases/tag/8.12.0
[redis-win]: https://github.com/redis-windows/redis-windows
[ffmpeg]: https://ffmpeg.org/legal.html
