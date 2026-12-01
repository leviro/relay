# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Development (split-process: API + worker, both with --watch)
npm run dev
npm run dev:api          # API server only
npm run dev:worker       # BullMQ worker only

# Production
npm start                # split-process (API + worker)
npm run start:single     # single-process fallback using the shared worker runtime
# Under PM2: same split topology, PORT/NODE_ENV read from .env at (re)start
npm run build && pm2 start ecosystem.config.cjs

# Tests (Jest with ESM via --experimental-vm-modules)
npm test
npm test -- tests/auth.test.js                  # single file
npm test -- -t "name of test case"              # by test name

# Lint
npm run lint

# CSS rebuild (Tailwind v4 with DaisyUI)
npm run build:css
```

Running **Node.js 24+**, **MongoDB**, and **Redis** are required for normal operation. `engines` is the floor; **CI and the container image both run Node 24**, so that is the version the suite is actually green on — keep `NODE_VERSION` in `.github/workflows/ci.yml` matching the Dockerfile's base image, or the artefact that ships is the one runtime nothing tests. `MONGODB_URI` and `REDIS_HOST`/`REDIS_PORT` are read from `.env` (see `.env.example`). `WORKER_MODE=separate` selects the split-process topology; `single` embeds the same worker runtime in the API process.

## Architecture

### Two-process split

This app intentionally runs as **two Node processes** that share state only through MongoDB and Redis:

- **API server** ([src/index.js](src/index.js)) — Express + React/Vite SPA hosting + Socket.io. Handles HTTP and exposes `/api/v1/*`. In split mode it does **not** load Baileys.
- **Worker** ([src/worker.js](src/worker.js)) — owns the Baileys socket and a BullMQ `Worker` consuming the `messages` queue. Concurrency is capped at `1` with a 30-msg/minute limiter (WhatsApp rate-limit safety) — do not raise these without a reason.

The split exists because Baileys keeps a long-lived WebSocket to WhatsApp; restarting the API for an HTTP change must not drop that connection. When editing, keep this boundary clean: **never import `services/whatsapp.js` directly from a controller/route**. Enqueue a BullMQ job instead (see [src/queues/messageQueue.js](src/queues/messageQueue.js)).

`start:single` / `WORKER_MODE=single` is a compatibility fallback that loads the shared BullMQ/Baileys worker runtime into the API process. Both code paths use BullMQ and must keep working.

`/api/media/*` is mounted **before** `internalOnly` in [src/index.js](src/index.js) on purpose: those URLs are loaded by `<img>`/`<video>` tags, which cannot send the `X-Requested-With` header that gate requires. They are still behind `requireAuth`.

### Cross-process events: Redis Pub/Sub → Socket.io

The worker publishes to Redis channels declared in [src/events/channels.js](src/events/channels.js) (`wa:session`, `wa:job:completed`, `wa:campaign:progress`, etc.). The API server subscribes to all of them and re-broadcasts each message verbatim on the matching Socket.io event name. **Channel names are the event names** — use the `CHANNELS` constants on both sides; never hard-code strings.

When adding a new realtime event:
1. Add a constant to `CHANNELS`.
2. Publish from the worker with `publisher.publish(CHANNELS.X, JSON.stringify(data))`.
3. Subscribe — already automatic via the `Object.values(CHANNELS)` loop in `index.js`.

### Telegram (queue `telegram`)

Telegram runs on its **own** BullMQ queue and worker ([src/queues/telegramQueue.js](src/queues/telegramQueue.js), wired up in `workers/runtime.js`). The `messages` queue is throttled for WhatsApp ban-safety and stalls whenever the Baileys socket is down; Telegram has neither constraint, so sharing that queue would make Telegram sends wait on an offline WhatsApp session.

- The bot token lives in [src/models/TelegramAccount.js](src/models/TelegramAccount.js). It is never projected into a DTO and never returned by an endpoint — only a masked hint is. All API calls go through [src/services/telegramApi.js](src/services/telegramApi.js), the only place the token is interpolated into a URL.
- **Interactive messages work on Telegram too**, through
  [src/lib/telegramInteractive.js](src/lib/telegramInteractive.js): a poll is
  `sendPoll`, link/copy buttons are an inline keyboard, and quick replies and
  list rows become a **reply keyboard**. That last choice is deliberate — a
  `callback_data` button needs the bot to answer a `callback_query`, and this
  app has no inbound receiver, so the recipient would tap and watch a spinner
  forever. A reply keyboard sends the text back as an ordinary message, which
  is what a WhatsApp quick reply does. One `reply_markup` per message means
  quick replies and call-to-action buttons cannot be combined; that is refused
  at compose time rather than silently dropping half of them. A call button
  becomes copy-the-number, because Telegram rejects `tel:` in an inline URL.
  Only the bot can send these — MTProto has no equivalent.
- **A bot cannot list its own chats** — the Bot API has no such method. Chats are discovered from `getUpdates` (which is destructive, so the sync runs as a durable worker command, never inline in the API process) or added manually by id/`@username`.
- Mirroring rules live in [src/models/ChannelLink.js](src/models/ChannelLink.js), one document per WhatsApp/Telegram pair. Fan-out is several rules, not an array — the relationship is many-to-many, which is what [client/src/pages/Mirroring.jsx](client/src/pages/Mirroring.jsx) manages by saving the cross-product of two multi-selects in one request.
- **Both mirror calls belong in the workers**, beside each other: `messageProcessor` for WhatsApp→Telegram and `telegramProcessor` for Telegram→WhatsApp. The Telegram one used to sit in `telegramController.sendMessage`, so a message sent from the Telegram page mirrored and the identical message sent from Compose did not — which reads as "linking is broken" and is very hard to see. Do not move either back into a controller.
- Two invariants in [src/services/messageMirror.js](src/services/messageMirror.js): a send whose source is already `mirror` is never mirrored again (otherwise a two-way link ping-pongs forever), and a mirroring failure never fails the original send.

### Rich text: one canonical form, two renderings

WhatsApp and Telegram disagree on markdown syntax, and only Telegram requires escaping. Message text is therefore stored in **canonical** markdown (`**bold**`, `__italic__`, `~~strike~~`, `` `code` ``, ```` ```lang … ``` ````) and rendered per platform at send time by [src/lib/richText.js](src/lib/richText.js) — never at compose time, so the same stored draft can go to either platform. [client/src/lib/richText.js](client/src/lib/richText.js) mirrors the rules so the editor can preview without a round trip; the server stays authoritative.

Italic is `__`, not a single `*`: with `**bold**` in the same syntax a one-character italic marker makes the toolbar toggle ambiguous (wrapping bold text produces `***x***`, and un-toggling strips one `*` off each bold marker). `*i*` and `_i_` still *parse* as italic so older drafts keep rendering, but the editor only ever writes `__`.

### Localization (English + Arabic, RTL)

The SPA ships two locales. There is no i18n library: [client/src/lib/i18n.jsx](client/src/lib/i18n.jsx)
is a ~150-line provider giving `useTranslation()` → `t(key, values)`, and
[client/src/locales/](client/src/locales/) holds the two catalogues. The pieces
that matter when adding UI:

- **Every user-facing string goes through `t()`.** `tests/locales.test.js`
  fails the build if a literal key is missing, if an interpolated key's group
  doesn't exist, or if the catalogues disagree about placeholders.
- **Missing keys fall back English → key.** Partial coverage renders as English
  rather than as a dotted path, which is what makes incremental translation
  safe. It also hides typos, hence the test above.
- **Plurals go through `Intl.PluralRules`, never a ternary.** Arabic has six
  categories against English's two, and `count === 1 ? a : b` is wrong there for
  2, for 3–10 and for 11–99. A catalogue entry opts in by being an object of
  categories; the test asserts every Arabic plural entry covers all six.
- **`defaultValue`** is for keys built from server data (`messageType.${type}`)
  so a value the API starts returning renders as itself, not as a key path.
- **Direction is a property of the locale**, applied to `<html dir>` by
  [client/src/lib/locale.js](client/src/lib/locale.js) — there is no separate
  RTL toggle to drift out of step. `client/theme-init.js` sets `lang`/`dir`
  before first paint, alongside the theme, so the layout never flips after load.
- **Use logical CSS properties** (`ms-*`, `ps-*`, `start-*`, `text-start`,
  `border-e`), never physical ones. Two exceptions are deliberate: syntax and
  identifiers (`cron`, JIDs, phone numbers, path templates, `used / max` pairs)
  carry `dir="ltr"` because bidi reordering makes them unreadable, and only the
  icons in the allowlist in `public/css/input.css` are mirrored — a blanket
  `scaleX(-1)` produces backwards logos and magnifying glasses.
- `Intl` is given an explicit tag **and numbering system** from `locale.js`,
  never `undefined`. Latin digits are pinned on purpose: a scheduler full of
  phone numbers and chat ids is far harder to cross-reference against WhatsApp
  itself in Eastern Arabic numerals. [client/src/lib/date.js](client/src/lib/date.js)
  is the only place that calls `Intl` for dates and numbers.
- Product names (WhatsApp, Telegram, Google Drive, S3, R2, cron, Baileys) stay
  in Latin script in both catalogues.

### Message pipeline (BullMQ queue `messages`)

Job names are defined in `JobNames` ([src/queues/messageQueue.js](src/queues/messageQueue.js)): `send-text`, `send-media`, `send-album`, `campaign-batch`. The processor lives in [src/workers/messageProcessor.js](src/workers/messageProcessor.js).

- **Scheduling** = BullMQ's `delay` option (not a cron) in both process topologies. `services/scheduler.js` only provides dashboard schedule queries/rescheduling helpers.
- **Campaigns** use `addBulk` with a deterministic `jobId` (`campaign-<id>-<index>`) so re-queueing is idempotent.
- Default retry: 5 attempts, exponential backoff starting at configurable `QUEUE_RETRY_DELAY_MS` (5s by default). Campaign jobs override to 3 attempts / fixed 60s.
- A failing job that throws `"WhatsApp is not connected"` is intentional — BullMQ will retry it once the worker reconnects.
- **`reconcileBullMessageJobs` walks every active record**, in `_id`-keyed
  batches, not the first 1,000. Capping it was fine on an ordinary restart and
  exactly wrong in the case it exists for: after Redis is lost the drift *is*
  the whole backlog, and anything past the cap stayed visible in the dashboard,
  absent from BullMQ, and was never picked up again — the pass runs once, at
  worker start. Its recurring half decides "latest occurrence per series" while
  scanning, since paging and ordering cannot both be keyed on `_id`; that costs
  one entry per schedule, not per occurrence.

### DTO layer

Every response is built by an explicit mapper in [src/dto/](src/dto/) — never by spreading a Mongoose document. This is what keeps `__v`, `passwordHash`, `keyHash`, the Baileys auth blob, the Telegram bot token and raw WhatsApp message keys out of HTTP responses. Each DTO module also exports the matching projection (`*_PROJECTION`), and the query that feeds a DTO passes it, so MongoDB only sends fields that are actually rendered. Add a field to a schema and it stays invisible until a DTO opts it in — that is the point.

Every date a DTO emits goes through [src/lib/dates.js](src/lib/dates.js) and is an ISO-8601 string or `null`, never `Invalid Date` and never a raw epoch. The client formats through [client/src/lib/date.js](client/src/lib/date.js). All models use Mongoose's automatic `createdAt`/`updatedAt`; the WhatsApp directory models keep `lastUpdated` only as a read-only virtual.

### Editing and recalling messages

A message the operator wants to change is in one of two states, and they are
different systems, not variants — [src/services/messageRevisions.js](src/services/messageRevisions.js)
exists to keep them apart. **Still queued**: rewrite the MongoDB record and
replace the BullMQ job, so the new text is what gets sent and no edit marker
ever appears. **Already delivered**: WhatsApp addresses an edit or a recall by
the original `messageKey`, so it needs the stored key and runs on the worker.

Both of WhatsApp's windows (15 minutes to edit, 48 hours to recall) fail
*silently* when exceeded — the server accepts the request and does not apply it
— so they are enforced before the call. [src/lib/revisionWindows.js](src/lib/revisionWindows.js)
holds that verdict, pure and dependency-free, so the DTO can offer a row exactly
the actions the endpoint would accept without pulling a BullMQ queue into the
DTO layer.

A campaign edit does both halves at once: queued recipients get their job data
rewritten, delivered ones get a WhatsApp edit. Doing only the second would leave
the tail of the campaign still sending the wrong text. The fan-out rides the
`messages` queue, not the durable command path — rewriting N delivered messages
is N sends as far as WhatsApp is concerned. A **personalized** campaign refuses
a bulk edit, because one replacement body would overwrite every recipient's own
rendering; recalling is still allowed.

### Webhooks (queue `webhooks`)

Outbound only — this app has no inbound webhook receiver. Its own queue for the
same reason Telegram and backups have theirs: an event announcing a *failed*
send must not queue behind the outage that caused it. `emitWebhookEvent` does
only the cheap half inline (find subscribers, enqueue) and never throws — the
caller has already done the real work.

The destination URL is operator-supplied and then requested by the server, which
is the SSRF shape. [src/lib/ssrfGuard.js](src/lib/ssrfGuard.js) checks scheme,
resolves the hostname and rejects **every** private/loopback/link-local answer.
The resolution check runs again on each attempt, not only when the URL was
saved.

**The delivery connects to the address that was checked.** `resolvePublicDestination`
returns the approved answers and the sender dials one of them through
`pinnedLookup` ([src/lib/agentRequest.js](src/lib/agentRequest.js)) — which is
why it is `node:https` and not `fetch`: undici resolves the hostname itself,
with no hook in between, so a name whose owner controls its DNS could answer
`93.184.216.34` for the check and `169.254.169.254` a millisecond later for the
connection. Only the address is pinned; the hostname still travels in `Host`
and in SNI, so virtual hosts and certificates keep working.

Two things that would quietly reopen it:

- **The connection pool.** Node keys pooled sockets by `host:port` — the name,
  not the address — and a reused keep-alive socket never calls `lookup`. A
  pinned request therefore gets its own non-pooling agent, so the pin applies
  to every delivery rather than to the first one to each host.
- **Redirects.** `requestThroughAgent` follows them for GET/HEAD only, and a
  delivery is a POST, so `302 http://169.254.169.254` comes back as a non-2xx
  and is reported rather than followed. The approved addresses are also not
  carried across a hop: they were approved for one host and say nothing about
  the next.

The signature covers `<timestamp>.<body>`; a MAC over the body alone stays valid
for as long as the secret does. Secrets are AES-256-GCM under their own scrypt
purpose, `select: false`, and reach a response exactly once. Event names in
[src/events/webhookEvents.js](src/events/webhookEvents.js) are a **public
contract** — unlike `CHANNELS`, they cannot be renamed freely.

### Public API docs

[docs/API.md](docs/API.md) is served at `/docs/api` (rendered), `/docs/api.md`
(raw) and `/docs/postman`, mounted outside `/api` entirely and unauthenticated
so the reference can be handed to whoever is writing the integration.
[src/lib/markdownPage.js](src/lib/markdownPage.js) renders it without a
dependency, handling exactly the constructs the document uses; it escapes on
output unconditionally and reintroduces markup only from its own recognized
constructs.

### Backups (queue `backups`)

Backups run on their own BullMQ queue and worker, scheduled with a **job
scheduler** (repeatable cron) rather than the `delay` the send queues use — a
backup repeats forever on an operator-set cron and must survive restarts.
Redis holds the timer, but MongoDB is the source of truth: `resyncAllSchedules()`
re-arms every stored schedule on worker start-up, because a flushed Redis would
otherwise silently stop backups forever.

A run produces one `.tar.gz` containing `manifest.json`, `database/<collection>.ndjson`
(MongoDB Extended JSON, written through the driver — **not** `mongodump`, which
isn't installed) and the `gallery/` files. It is written to a temp file first:
both upload paths need the exact byte length and payload hash up front. See
[src/services/backupArchive.js](src/services/backupArchive.js) and the
dependency-free tar writer in [src/lib/tarStream.js](src/lib/tarStream.js).

Destination credentials are AES-256-GCM ciphertext via
[src/lib/secretCrypto.js](src/lib/secretCrypto.js), keyed off `config.sessionSecret`
with a per-caller `purpose` salt. The `credentials` field is `select: false` and
the DTO never names it — only `credentialHints` (non-secret values in full,
secrets as a four-and-four preview) reaches the client. S3/R2 uploads sign
SigV4 by hand ([src/services/storage/s3Client.js](src/services/storage/s3Client.js));
Google Drive uses the operator's own OAuth client and stores a refresh token
([src/services/storage/googleDrive.js](src/services/storage/googleDrive.js)).
The Drive OAuth callback is mounted **before** `internalOnly` in `src/index.js`
for the same reason `/api/media` is — it arrives as a top-level browser
navigation and cannot send `X-Requested-With`.

Retention deletes by **recorded `remoteKey`**, never by listing the destination
and matching names, so a shared bucket can't lose a file to a pattern match.

### The compose preview's chat header

The preview answers "what will they actually see?", and half of that answer is
the header. It shows the recipient's **real** photo, name and counts, fetched
per platform and cached in [src/models/RecipientProfile.js](src/models/RecipientProfile.js) —
the image is `select: false` and reaches the browser through
`/api/media/profile/:platform/:peerId/avatar`, the same arrangement channel
avatars use and for the same reason.

All three clients live in the worker, so a refresh is a durable
`FETCH_PROFILE` command; [src/services/recipientProfile.js](src/services/recipientProfile.js)
serves the cached row immediately and lets the refresh run behind it, because a
preview must not block on a WhatsApp round trip while the operator is still
typing.

**Presence is only ever real on one path**, and that asymmetry is the whole
design ([src/lib/presence.js](src/lib/presence.js) documents it):

- The **Telegram Bot API has no presence at all** — no field on `ChatFullInfo`,
  no method — because Telegram withholds it from bots deliberately.
- The **Telegram personal account (MTProto)** has `UserStatus`, the same six
  constructors the official apps render, so that path shows genuine
  online/last-seen.
- **WhatsApp** reports presence only after an explicit `presenceSubscribe`, only
  for individual chats, and only when the other account's privacy allows it.
  This app does not subscribe: that is an action taken against the account for a
  cosmetic gain.

So when nothing is known the header renders **no second line**, which is what
WhatsApp itself does. Do not "fix" that by restoring a default "online" — an
operator cannot tell a plausible guess from a fact, and an hour-old "online" is
not a stale detail but a false statement about a person. `presenceAt` exists so
a precise reading expires (`isPresenceFresh`) while the fuzzy buckets, which
describe a window rather than an instant, do not.

### Emoji: `emoji-picker-element`, no artwork

The picker is [emoji-picker-element](https://github.com/nolanlawson/emoji-picker-element)
wrapped by [client/src/components/EmojiPicker.jsx](client/src/components/EmojiPicker.jsx) —
Emoji 17 data, skin tones, ZWJ sequences, search, categories and
frequently-used, with the database kept in IndexedDB so the 430 KB of names and
tags is parsed once rather than on every open.

**No emoji artwork ships, and none should.** The project is resold, and every
image set is licensed: Apple's is restricted to Apple platforms, Twemoji is
CC-BY and OpenMoji CC BY-SA — both requiring visible attribution wherever the
artwork appears, in every customer's copy. Codepoints are not owned by anyone,
so emoji render in the font the viewer's device already has, which is what
every other app on that machine does. The element also hides emoji it detects
the device cannot draw, so nothing is offered that would arrive as a box.

The licence surface is now two Apache-2.0 notices reproduced in the
distribution — `THIRD_PARTY_NOTICES.txt` and `LICENSES/`, both written by
`npm run build:emoji-data` — with nothing shown to the end user. The data is
**self-hosted** at `public/emoji/en.json` rather than the library's default CDN,
because there is no CDN in the CSP and the dashboard is expected to work on a
LAN with no outbound internet.

Three things about wrapping a web component in React that are easy to get
wrong, all of which were:

- **`i18n` must always be a real object.** Clearing it to fall back to the
  built-in default throws `undefined.regionLabel` mid-render and leaves a
  picker whose search box works and whose grid is permanently empty — which
  reads as a data problem and is not one. English gets `i18n/en.js` explicitly.
- **`dataSource` and `i18n` are properties, not attributes**, so they are
  assigned to the node in a ref callback rather than passed as JSX props.
- **Outside-click detection needs `composedPath()`.** A click inside the shadow
  root reports the host as its `target`, so a `contains` check closes the
  popover on every pick.

The module is imported on first open, so it lands in its own ~13 KB gzipped
chunk that an operator who never opens the picker never downloads.

### Row details: one kit, one dialog per table

Every table keeps its rows human — names, phone numbers, `@usernames` — and
moves everything else (technical ids, full message text, errors, timestamps)
into a details dialog opened by clicking the row.
[client/src/components/DetailsModal.jsx](client/src/components/DetailsModal.jsx)
is the whole vocabulary: `rowClickProps` (a target-side guard, so buttons,
toggles, links and menus inside the row keep working; Enter/Space for
keyboard), `CLICKABLE_ROW_CLASS`, `DetailsDialog`, `DetailRow` (LTR-pinned
identifier + copy button, skips empty values), `DetailFacts` (label/value grid
that skips empty values) and `DetailText` (full prose the table truncated).
Labels come from the shared `details.*` locale group before a page grows its
own. [client/src/components/JobDetails.jsx](client/src/components/JobDetails.jsx)
is the shared dialog for anything shaped like a job DTO — Queue, Scheduled,
the dashboard's upcoming table, and the Telegram Messages tab (through a
field-name adapter) all open the same one. Rows whose click already *does*
something (the personal-chats table selects the send target; the log-file list
selects the file) keep that behaviour and get no dialog. When adding a table,
use the kit; do not hand-roll another `<dialog>`.

### Tab strips scroll; they never wrap

Every filter/segment row goes through
[client/src/components/ScrollTabs.jsx](client/src/components/ScrollTabs.jsx) —
one `role="tablist"`, `flex-nowrap`, `overflow-x-auto`, scrollbar hidden, the
active tab scrolled into view (including on first render, so a filter restored
from the URL is not off-screen).

A `flex-wrap` row of buttons is what it replaced, and wrapping is the bug: the
Queue's six statuses took three lines and pushed the table they filter below
the fold, and a wrapped `tabs-box` drew its rounded container around a
two-line block so the selected tab stopped looking like part of the row. Do
not hand-roll another `tabs tabs-box` — add the strip to `ScrollTabs`.

`hideLabelsBelow` is for strips whose icons carry the meaning alone (the
gallery's five kinds). The label stays in the accessible name either way, so
no tab is ever icon-only to a screen reader. `tooltip` exists because a
disabled button fires no pointer events, so the reason a type is unavailable
has to hang off a wrapper rather than a `title`.

The dashboard header shows **no page title**. Every page opens with its own
heading, and on a phone that bar is too narrow to spend on a repeat; the route
survives as an `sr-only` `<h1>`.

### Compose is a coordinator, and there is a budget stopping it growing back

`handleCompose` was 457 lines at a cyclomatic complexity of 110 — and most of
that was not sending anything. Three concerns were tangled through it, and each
now lives where it can be read on its own:

- **The decisions** — which of four routes a request takes, and which
  combinations are impossible — are pure functions of the request in
  [src/services/compose/composePlan.js](src/services/compose/composePlan.js).
  Every refusal returns a *message*, never a response: the caller owns the
  status code and, more importantly, owns deleting the files the request had
  already written.
- **The files** are [src/services/compose/mediaClaim.js](src/services/compose/mediaClaim.js),
  with one rule — a file is deleted unless a queued job claimed it. That used
  to be `cleanupUnclaimedUploads()` called by hand at twenty-odd exits, and
  missing one is invisible until a disk fills or a scheduled send finds its
  file gone.
- **Each route is its own function**: Telegram-only, label campaign,
  local-group campaign, single target.

The durable worker commands went the same way:
[src/workers/commandHandlers.js](src/workers/commandHandlers.js) is a
`command → handler` registry, so `processCommand` keeps only what is true of
every command (signature, staleness, replay) and knows nothing about what any
of them does. Each handler validates its own arguments — `verifySignedCommand`
proves the payload was minted here and is not a replay, and nothing about
what is *in* it.

`services/whatsapp.js` was the last one on the list, and is now four files.
Its newsletter-media block moved to
[src/services/whatsapp/newsletterMedia.js](src/services/whatsapp/newsletterMedia.js)
because it was entirely parameter-driven — the safe piece to take first — and
the proxy agent it needs is published through
[src/services/whatsapp/mediaAgent.js](src/services/whatsapp/mediaAgent.js), so
code that only *uses* the agent does not import the connection service and
cannot reach the rest of its state. **Note which `generateThumbnail` and
`getAudioDuration` that module imports**: Baileys' own, not this repo's
look-alikes — `lib/audioConverter.js` exports a `getAudioDuration` that takes a
path, and `resolveMediaSource` hands over a Buffer as often as a path.

The send adapters then moved to
[src/services/whatsapp/senders.js](src/services/whatsapp/senders.js), which
needed a seam first: they read the connection service's module-level `sock` and
`sessionGeneration` directly, which is the only reason a file about
*connecting* to WhatsApp also held five hundred lines about what a video
message's `mimetype` should be.
[src/services/whatsapp/socketGateway.js](src/services/whatsapp/socketGateway.js)
is that seam, and it follows `mediaAgent.js`'s shape: **the lifecycle publishes
(`publishSocket`, one writer) and the senders read.** It owns three properties
that used to be scattered — the serialising operation tail, the
generation-and-identity check that stops a message built for the old socket
going out on the new one during a reconnect, and the newsletter plaintext-node
route, so no sender has to know a channel is different.

`whatsapp.js` re-exports the senders rather than repointing the call sites:
`messageProcessor.js` and the durable command handlers import them from it by
name, and the move is meant to be invisible to them.

**The move was made safe by writing the tests first.**
[tests/whatsappSenders.test.js](tests/whatsappSenders.test.js) characterises
every sender against a recording socket, field by field, and did not change
when the code moved. That is the whole argument: what a recipient receives is
the object handed to `sendMessage`, and a dropped `mimetype`, a `ptt` that
became false or a lost `albumParentKey` produce no error anywhere. The
lifecycle itself is still in the big file, which is now 1,432 code lines rather
than 1,812.

**`npm run complexity` is a ratchet, and CI runs it.**
`complexity-budget.json` records lines and branch count for every file over
300 lines; the build fails when one exceeds its own recorded figure.
`npm run complexity:update` re-records — lower is free, higher has to appear in
a diff a reviewer can see. The numbers are proxies on purpose (see the header
of `scripts/complexity-budget.mjs`): it is a smoke alarm for "this file grew
another 300 lines", not a thermometer.

### The pages are coordinators too, over domain hooks

The same shape on the client. `Compose.jsx` was 1,779 code lines at 163
branches and `Contacts.jsx` 1,571 at 104; they are 308 and 398 now, and what
is left in each is the work no domain owns — loading the page's own payload,
which tab is showing, which dialog is open.

The state moved into hooks named after **domains, not screens**:

- Compose: [useComposeRecipient](client/src/hooks/useComposeRecipient.js) (who
  it goes to), [useComposeMessage](client/src/hooks/useComposeMessage.js) (what
  is in it), [useComposeSchedule](client/src/hooks/useComposeSchedule.js) (when
  it leaves) and [useComposeSubmit](client/src/hooks/useComposeSubmit.js).
- Contacts: [useContactDirectory](client/src/hooks/useContactDirectory.js),
  [useContactGroups](client/src/hooks/useContactGroups.js) and
  [useContactImport](client/src/hooks/useContactImport.js), beside the existing
  `useContactCrud` and `useContactValidation`.

Three things about that arrangement are deliberate, and undoing any of them
puts the tangle back:

- **Separate hooks, not one `useCompose()`.** A single hook holding forty
  values moves the mess rather than removing it. The *edges* are the
  interesting part and they are visible in the call site: the message domain
  takes `capability` (platform + identity + target) because a message type can
  become impossible without anybody touching the message, and the schedule
  domain takes two booleans because recurrence is unavailable to a Telegram
  send and to any target that fans out into a campaign. Three edges, all
  declared.
- **A section takes one domain object, not thirty props.** `RecipientCard`
  takes `{recipient, directory, connection}`. Adding a field to a domain
  changes nothing downstream, which is what stops a section extraction from
  becoming prop-drilling.
- **Corrections live next to the state they correct.** The effect that clears
  an impossible message type is in the message hook; the one that clears
  recurrence is in the schedule hook. An effect that silently discards
  something the operator set, three hundred lines from the field, is
  unreadable.

**Cancel a superseded request.** Every async-in-effect on the client drops a
response the user has moved past — `useRecipientProfile` with an
AbortController, `useRecipientSearch` with a debounce *and* an abort,
`useContactGroups`, `useShareImport` and `Campaign` with a flag. The label-chat
lookup did not, and whichever of two in-flight requests answered last won:
a chip list belonging to the previously selected label, under the current one,
about a send that goes to thousands of people.

**A portalled menu has to fit on the screen.**
[ActionMenu](client/src/components/ActionMenu.jsx) positions itself
`position: fixed` from the trigger's rect, which is what stops a table's
`overflow-x: auto` clipping it — and is also why running past the bottom edge
is not "further down the page" but *unreachable*. It opens upwards when there
is no room below and pins inside the viewport with `max-height` when neither
side fits. The measurement needs two passes, because the portal does not exist
until the first one has run.

### `{{name}}` is answered where the recipient is known

[src/lib/messageVariables.js](src/lib/messageVariables.js) fills `{{name}}`,
`{{first_name}}`, `{{phone}}` and `{{jid}}` at **queue time**, in
`handleCompose` for a single target and in `createCampaign` for a fan-out
(which writes `personalizedText` per recipient — the field the spreadsheet
path already used and the worker already prefers). Before this, only the
spreadsheet path substituted anything, so a template loaded into Compose
delivered the literal braces.

It differs from `templatesService.applyVariables` in one way that matters:
**an unknown placeholder is left as written**. On the spreadsheet path the
columns define the complete variable set, so an unmatched one is a typo worth
erasing; in Compose there is no such contract, and deleting text the operator
wrote is worse than showing them that `{{discount}}` is not something this app
knows. The template editor marks which placeholders are auto-filled.

Note the matcher is two regexes: `RegExp.test` on a `/g` pattern advances
`lastIndex`, so one shared regex would have made `hasMessageVariables` return
alternating answers and skip substitution on every other send.

### Template categories are a list, not a side effect

[src/models/TemplateCategory.js](src/models/TemplateCategory.js) plus
[src/services/templateCategories.js](src/services/templateCategories.js).
Templates still store the category **by name**, not by id, so a template whose
category was deleted keeps working and keeps showing what it was filed under.
Listing merges the curated collection with the names templates are actually
using, so introducing the collection did not empty anybody's picker. Renaming
rewrites the templates filed under it in the same operation — the name is the
link, so a rename that skipped them would orphan every one; deleting files them
back under `general`.

### Contact validation state does not live in events alone

A published Socket.IO event only reaches a browser connected at that moment, so
a reload, a navigation or a silently dropped socket used to lose the run —
which is what "I have to refresh to see the result" was. The processor now also
records progress on the BullMQ job, `GET /api/contacts/validation-status`
reports it, and the page asks on mount, polls while a run is active, and
re-reads the contact list when one ends.

### Autofill hints are not optional

Android's autofill service offers whatever it can when a field gives it no
hint — focusing "Group Name" raised the keyboard's password/credit-card strip.
Every `<input>` in the SPA carries an `autoComplete`, and
`tests/inputAutofill.test.js` fails the build if one does not. Only the login
form and the sudo-password prompt use a real credential token; a bot token or
an S3 secret in a masked field is not a website password, and inviting the
browser to save it under this origin is worse than the masking is worth.

### FCM: two things that made push silently never send

**`privateKeyEncrypted` is `select: false`.** It was read through the generic
`getSettings()` helper, which does a plain `findOne().lean()` — so the field
was always `undefined`, `loadCredentials()` returned null on every call, and
every send was skipped before it started. Push was configured, the settings
page said "Push is set up · 2 devices registered", and not one message had
ever left the server. `loadCredentials()` now asks for the field by name
(`.select("+push.fcm.privateKeyEncrypted")`), the way every other deselected
field in this repo is read, and `GET /notifications/settings` only reports
`enabled` when the key is actually there — a card claiming "set up" over a
service that cannot send is what kept this invisible.

### FCM: `fcm_options.link` must be absolute https

The field cannot take the app's own relative links (`/queue`, `/`) — FCM
rejects the whole message with a 400, and since push is fire-and-forget the
rejection only ever reached a log line. That is what "push is set up, two
devices registered, nothing arrives" was.
[src/services/pushFcm.js](src/services/pushFcm.js) now resolves it against
`config.appBaseUrl` and **omits the field** when the result is not https
(a `localhost` dev server), which is safe because the click is routed from
`data.link` by the service worker anyway.

Because every other push call is deliberately silent, `POST
/api/notifications/push/test` is the only path that reports a result — token
count, accepted count, and Google's own `errorCode` for the rest. Without it a
misconfiguration is indistinguishable from a working setup.

### A recipient picker searches the server, not the tab

[src/services/recipientSearch.js](src/services/recipientSearch.js) is the one
place that knows how to find a recipient, and
`GET /api/compose/recipients?kind=…&q=…` is the only way a picker gets rows.
Compose and the campaign builder used to be handed **every** contact, group,
channel and Telegram chat the account had, on every page load, and filter them
in JavaScript as the operator typed — a query, a sort, a JSON body and a React
list all growing with how successful the account is, and all discarded the
moment one row was picked.

- **One table describes every kind** — collection, searched fields, base
  filter, and what an option looks like — because four pickers with four
  hand-written searches is four subtly different behaviours. The base filter is
  where "don't offer a send WhatsApp will refuse" lives (an announcement group
  this account cannot post in, a channel it does not administer, a Telegram
  chat with `canPost: false`).
- **A regex, not a text index.** Operators search by fragment: half a name, the
  middle of a phone number, a `@username` without the `@`. A text index matches
  whole words and word prefixes and would miss all three. The term is escaped
  (a pasted `+20…` is otherwise an invalid pattern) and length-capped.
- **Keyset cursors over `(sortField, _id)`**, not `skip`: the directory is
  written by a background sync while somebody is paging, so an offset shows a
  row twice or not at all.
- **The page still sends a first page**, so a picker renders before anything is
  typed, plus `recipientCounts` — which is what lets it say "50 of 5,300, type
  to search" instead of looking like a directory with 50 rows in it.
- `SearchableSelect` takes `onSearch` for a dropdown and
  [useDirectoryPage](client/src/lib/useDirectoryPage.js) backs the campaign
  builder's list. Both debounce and abort the previous request — without the
  abort, a fast typist's earlier broad search lands after the narrow one and
  replaces it.

`services/waDirectory.js` still has whole-list reads for the pages that render
a directory rather than pick from one, but they are capped at
`DIRECTORY_LIMIT` now. An unbounded directory read is a shape worth not leaving
around for the next caller.

### A campaign's recipients are their own collection

[src/models/CampaignRecipient.js](src/models/CampaignRecipient.js), reached
only through [src/services/campaignRecipients.js](src/services/campaignRecipients.js).
They used to be an array embedded in the campaign, which is the right shape for
ten recipients and breaks three ways at five thousand: a BSON document is capped
at 16 MB, marking recipient 4,000 as sent rewrote a document holding all of
them (so a campaign got slower the further it got, and every delivery contended
on one document), and reading one recipient meant loading every recipient.

- **`index` survives the move**, because it is the last segment of the BullMQ
  job id and that id is what makes re-queueing idempotent. It is unique per
  campaign.
- **Nothing is unbounded.** Writes, the detail page, the fan-out and the
  edit/recall sweep all go through `RECIPIENT_CHUNK` (500) — `insertRecipients`,
  `eachRecipientChunk`, `listRecipients`. A `queueCampaign` for 5,000
  recipients is ten `addBulk` calls, and each recipient's delay is still the
  one computed for its own position, so a chunk boundary changes nothing about
  the spacing.
- **The counters move separately from the row.** `recordRecipientOutcome`
  writes the recipient guarded on it not already being terminal and *returns
  whether it won*; only then does the campaign's `sentCount`/`failedCount`
  increment. That is what stops a BullMQ retry counting a recipient twice.
- **`personalized` is stored on the campaign**, not derived. Deciding whether a
  bulk edit is allowed used to mean scanning every recipient.
- **Deleting a campaign deletes its recipients.** They are not children of the
  document any more, so nothing removes them implicitly.

`migrateEmbeddedRecipients()` moves what older installations wrote, one
campaign at a time, upserting on `(campaignId, index)` — so it is idempotent
and safe to run from the API and the worker at once, which is what both do at
start-up. The `recipients` field is still declared on `Campaign` (as
`select: false`) purely so that migration can read it.

`MAX_CAMPAIGN_RECIPIENTS` lives in the campaign service because the public API
enforced a ceiling and the dashboard did not — the same service had two
contracts depending on which door the request came through.

### Campaigns are rows in the queue views too — one row each

Campaign sends never create MessageQueue documents (they go straight into
BullMQ as `campaign-batch` jobs), so the Queue, Scheduled and dashboard views,
which all read MessageQueue, showed nothing at all for them — a campaign
looked like it had been dropped. `toCampaignJobDto`
([src/dto/job.js](src/dto/job.js)) shapes a campaign like a job row so those
views can list it unchanged.

**One row per campaign, not one per recipient**, for exactly the reason a
recurring schedule is one row: projecting a 5,000-recipient campaign into the
queue would bury every other message, and the per-recipient state already has
a home on the campaign's own screen. The row links there, and offers none of
the per-message verbs — cancelling or editing "a campaign" from a queue row
would address the wrong thing.

The status mapping runs both ways: `CAMPAIGN_STATUS` in the DTO (campaign
state → job status) and `CAMPAIGN_STATES_BY_JOB_STATUS` in
[src/services/queue.js](src/services/queue.js) (the filter's inverse). A
campaign only counts as `scheduled` while its start time is still in the
future, or a queued one would appear under two filters at once.

### Toasts live in the top layer

A `<dialog>` opened with `showModal()` is promoted to the browser's top layer,
above every stacking context — so no `z-index` could put a toast over an open
modal, and every error raised while a dialog was open was painted underneath
it. The stack is therefore a `popover` (`.toast-stack` in
`public/css/input.css`), the other thing the browser promotes, opened whenever
there is something to show. It sits at the **top** of the viewport, where the
dialog it refers to already has the operator's eye. Where popovers are
unsupported it renders as an ordinary fixed element — below a modal, but not
lost.

### Naming a job's recipient

[client/src/lib/recipientIdentity.js](client/src/lib/recipientIdentity.js) is
the only place that decides. `recipient_phone` is the JID's **local part**
(`services/recipientDirectory.js`), so for a group, channel or newsletter it is
an 18-digit id, not a number — printing it under the label "Phone", as the
details dialog did, is the app asserting something false about the recipient.
A name shows with the number beside it; an unnamed recipient shows the number,
or the chat id when there is no number. Never "Unknown" above an identifier the
row already has.

A job also records `galleryItemIds` — which gallery originals its media was
copied from. The queue deletes a message's media once it is delivered, so that
id is the only surviving handle on what was actually sent, and it is what lets
the details dialog still show the picture.

### Recurring schedules: one row, not fifty

`getUpcomingScheduled()` returns **one row per schedule** and attaches
`nextOccurrenceAt`. A recurring job has exactly one pending send; projecting
the rest produced a year of identical rows that buried every other schedule.
`getUpcomingScheduled(limit, {expandRecurring: true})` is for the calendar and
the heat map, where a dot on every Friday is the point.

### One contact, two identities

WhatsApp now addresses accounts by **LID** (`<id>@lid`) as often as by phone
number (`<msisdn>@s.whatsapp.net`). A message key carries one in `remoteJid`
and the other in `remoteJidAlt`; a `contacts.upsert` carries whichever
WhatsApp prefers in `id`, plus optional `lid`/`phoneNumber`. Storing the one
that arrived first splits a person into two rows and makes every lookup miss,
so all writers go through
[src/lib/waContactIdentity.js](src/lib/waContactIdentity.js): both forms are
kept, and the document key is the phone JID when known so the pickers and the
send path resolve against it. A filter that tests `endsWith("@s.whatsapp.net")`
is a bug — it drops every LID-addressed chat.

**Which row to write is `contactWriteTarget`, not `{jid: identity.jid}`.**
Several Baileys payloads name only the LID — a `picture` notification is
`{id: <lid>, imgUrl}`, and the `contacts.update` emitted beside every inbound
message is `{id: jidNormalizedUser(participant ?? remoteJid), notify}` — so
filtering on the resolved key alone upserted a second nameless, numberless row
beside the one the history sync had already built under the number, which is
the split this module exists to prevent arriving through the back door. A
LID-only write therefore also matches the stored `lid` (indexed, sparse) and
leaves the found row's key alone; the mirror case, a number turning up for a
row only ever known by LID, **re-keys that row in place** rather than forking
it. `imgUrl` is a sentinel on that path, never a URL: `"changed"` says only
that it changed and is ignored, `"removed"` clears the stored value.

**A message envelope has no name but `pushName`.** The address-book name lives
on the phone and never travels, so `pushName` is stored as `notify` (the same
field a contact sync fills) and the UI renders `name || notify`. It never
overwrites `name`, and a group message's `pushName` belongs to
`key.participant`, not to the group.

Two Baileys 7 event names to get right, because the old ones fail silently:
`contacts.upsert` (there is no `contacts.set`) and `messaging-history.set`.

**`isLatest` is not guaranteed.** It is WhatsApp's own "history sync finished"
flag, and an account with nothing left to send simply stops sending batches —
which left the page spinning "Syncing Data…" for the rest of the session. A
quiet-period watchdog in `whatsapp.js` finalizes the sync as well, and it
refuses to declare completion while `directorySyncing` is still true.

### A group has two identities too, and `groups.update` is a partial

[src/lib/waGroupIdentity.js](src/lib/waGroupIdentity.js) is to `WaGroup` what
`waContactIdentity.js` is to `WaContact`, and it exists because both halves of
`updateGroups` were wrong in ways that only showed up in the pickers.

**`userIsAdmin` was false for every group.** A participant is addressed by LID
as often as by phone number, so `participant.id` is frequently not comparable
to `sock.user.id` at all — the PN arrives beside it as
`participant.phoneNumber` when the server sends one, and this account's own LID
is `sock.user.lid`. The device suffix is the other half: `sock.user.id` is
`<msisdn>:<device>@s.whatsapp.net` and a participant id never carries a device,
so `id.split(":")[0]` returned the whole JID on one side and a bare number on
the other and could never match. Both sides now reduce to `<user>@<domain>`;
the domain stays in the key because a LID and a phone number that share digits
are two different accounts.

**`groups.update` is a `Partial<GroupMetadata>`** — `{id, subject}` for a
rename, `{id, announce}` for a permission flip, `{id, desc}` for a description
edit. Writing every column on each event blanked the name, the owner, the
creation time and the participant count, and reset `isAnnounce`, so renaming an
announcement group re-advertised it as sendable. `buildGroupUpdate` writes only
what the payload carried. Full metadata — anything with a `participants` array,
so `groups.upsert`, `groupMetadata()` and `groupFetchAllParticipating()` — is
still authoritative and does clear what it omits. **A partial never upserts**:
it names a group we may not have, and `{id, inviteCode}` would otherwise put a
nameless row in every picker.

Consequently `canSend` (announcement group ⟹ admins only) is derived by an
**aggregation-pipeline update**, not a `$set`: a partial supplies at most one
of the two columns it depends on, so only the server can see the other one's
stored value. `computeCanSend` is the same rule in JavaScript for the callers
that need it, and `tests/waGroupIdentity.test.js` evaluates the pipeline to
hold the two spellings together. The pipeline also carries `createdAt`/
`updatedAt` via `$$NOW`, because Mongoose cannot add timestamps to one — hence
`bulkWrite(..., { timestamps: false })`.

`groups.upsert` is a separate event from `groups.update` and both are needed:
it is the only announcement that this account was added to (or created) a
group, so without it a new group stayed invisible until the next reconnect.

**Leaving a group deletes the row.** Baileys folds leaving into
`group-participants.update` with `action: "remove"`, and the handler's usual
answer — refetch `groupMetadata()` — is not available once it is us who left:
the call answers 403, so the row kept its old `canSend` and went on offering a
group WhatsApp will refuse. No resync clears it either, because
`groupFetchAllParticipating()` only returns groups this account is still in.

Baileys 7 reports participants as **objects** (`{id, phoneNumber, lid, admin}`),
not JID strings, so anything logging them needs `participantLabel`.

### Channel avatars come from `direct_path`

`newsletterMetadata()` returns the WMex result verbatim, so a channel's picture
is at `thread_metadata.picture` and is `{id, direct_path}` — there is **no**
top-level `picture` and no `url`. Reading `metadata.picture.url` yielded
`undefined` for every channel, leaving `profilePictureUrl()` as the only source,
which WhatsApp answers for a `@newsletter` target slowly if at all: the result
was a stored `imageId` on every channel and an image on none. The URL is built
from `direct_path` with Baileys' own `getUrlFromDirectPath`.

### Telegram video needs its own measurements

Sent as a bare file, a video reaches Telegram as `duration: 0, w: 1, h: 1` and
the recipient sees a grey box with a download arrow — Telegram will not generate
a preview for something declared one pixel wide.
[src/lib/videoMeta.js](src/lib/videoMeta.js) reads `mvhd` and `tkhd` out of the
MP4 container directly rather than shelling out. ffmpeg **is** in the container
image (the Dockerfile installs it and asserts it at build time, because
`lib/audioConverter.js` needs it for voice notes), but a send path that would
break outside Docker — a bare `npm start` on a machine without it — is not
worth the dependency when the header parse is twenty lines. Both send paths pass the result through, and both mark
the clip streamable. Note the spelling trap: `sendMessage` takes
**`supportStreaming`** and forwards it to `sendFile`'s `supportsStreaming`; the
extra "s" is a silent no-op.

### Notifications: three layers, only one guaranteed

`notify()` ([src/services/notifications.js](src/services/notifications.js)) is
the single entry point, callable from either process. It stores the row,
publishes it on `CHANNELS.NOTIFICATION_NEW` (which the API re-broadcasts as a
Socket.IO event of the same name), and lets FCM run behind it. It **never
throws** — every caller has already done the real work (sent the message,
finished the campaign), and a notification must not undo that. The layers:

1. **Feed + bell counter** — always, no permission, no configuration. This is
   the fallback the design rests on: the count in the header is correct
   whatever the operator did or did not allow.
2. **Desktop popups** — the Notification API once permission is granted. Loud
   events (warning/error) pop even with the tab focused; the rest wait until it
   is hidden, because a success popup interrupts to say what is already on
   screen.
3. **FCM push** — the only thing that reaches a closed tab, and the only part
   needing an operator's own Firebase project. See [docs/NOTIFICATIONS.md](docs/NOTIFICATIONS.md).

`message.sent` is **off by default** and campaign sends never notify per
recipient — a 5,000-recipient run would otherwise raise 5,000 notifications,
and `campaign.started`/`campaign.completed` already tell that story. Failures
do notify per recipient, campaign or not.

Two hooks catch "every error" in one place each: `sendError` for the
dashboard's own 5xx and `res.apiError` for the whole `/api/v1` surface. Both
import the service lazily and never await it, so reporting an error can never
raise another.

The service worker renders the push itself ([public/sw.js](public/sw.js))
rather than importing the Firebase SDK — that keeps the feature CDN-free (the
CSP has no CDN and the app is expected to run on a LAN) and is what puts the
app's own icon and name on every notification. The browser SDK is imported
only when push is configured *and* permission granted, so it stays out of the
main bundle. Notification **titles are localized on the client** from the type
(`notificationType.<group>.<name>` — nested, because the i18n lookup splits on
dots); the server's English title is the fallback and is what a push carries,
since a service worker has no translator.

### Reconnecting is unconditional

Baileys' contract is one line: **when the socket closes, open a new one unless
the reason was `loggedOut`.** [src/services/retry.js](src/services/retry.js)
implements exactly that, and nothing else may add a condition in front of it.

Two things used to. The reconnect ran only `if (isManualStart)` — true only for
a session somebody had started by clicking Connect in *this process's*
lifetime. A session restored on worker start-up goes through
`startConnection(false)`, so the flag was false for the one case that matters:
the long-lived production connection. The first dropped frame ended it, the log
said "Auto-connect failed, waiting for user…" about a connection that had been
sending for hours, and the queue stalled until somebody noticed. On top of that
it gave up after five attempts — fifty seconds — and waited for a human.

So: **no attempt ceiling.** Backoff doubles from `RECONNECT_BASE_DELAY_MS` and
caps at five minutes, forever. `MAX_RECONNECT_ATTEMPTS` is now the point at
which the operator is *told* it is still down, not the point at which trying
stops; the Connections page prints "attempt N" with no denominator, because a
denominator would be a promise the app cannot keep.

Three details that are easy to lose:

- **A throw re-arms the loop itself.** A failed `startConnection` creates no
  socket, so no `close` event will arrive to schedule the next attempt. Both
  the timer callback and `initWhatsApp`'s start-up path call
  `handleConnectionFailure` on the throw, or the loop ends silently on the
  first synchronous failure (a machine rebooting before its network is up).
- **`515` reconnects immediately**, everything else backs off. That is
  `restartRequired`, which WhatsApp sends right after pairing.
- **A deliberate disconnect cancels the timer.** `deleteSession`, `reconnect()`
  and a manual `startConnection` all call `cancelRetry()`, or a pending attempt
  opens a second socket — with credentials `deleteSession` is mid-way through
  erasing.

The disconnect notification and webhook fire once per *outage*, not per
attempt: a failed reconnect closes the socket again, so an overnight outage
would otherwise be a hundred identical notifications describing one event.

The delay carries **±25% jitter**, so installations that lost the same upstream
do not retry in a synchronized wave — which is what turns a brief outage into a
sustained one. Not full jitter: the Connections page prints the time to the
next attempt, and a number jumping between zero and the ceiling reads as a bug.
Consequently the page's countdown comes from a stored `nextAttemptAt` rather
than being recomputed from the attempt counter, which was a step ahead anyway
(the counter is incremented after the delay is chosen).

### The WhatsApp connection's proxy

Which IP the connection opens from is one decision with **one source of
truth: the Settings document** ([src/services/connectionProxy.js](src/services/connectionProxy.js)),
resolved fresh on every (re)connect in the worker. A stored `waProxy.urlEncrypted`
is used; empty means connect directly. `.env`'s `WA_PROXY_URL` is only a
first-run seed: the first read finds `waProxy.initialized` false, copies the
`.env` value into the document, sets the flag, and never reads `.env` for the
proxy again — so a proxy the operator later removes is not re-seeded on reboot,
and an operator never needs to touch `.env`. The URL is AES-256-GCM ciphertext
(purpose `wa-proxy-url`) because proxy URLs carry credentials; the raw value
never reaches a response or a log line, only `maskProxyUrl` output does, and
the page treats a blank save as "keep what's stored" (Remove is an explicit
button) so the password never round-trips. One agent serves both the Baileys
WebSocket `agent` and `fetchAgent`, or media would leave from a second IP. An
unusable proxy **throws and fails the connect** — never a silent direct
connection, which would expose exactly the IP the proxy exists to hide.

**`fetch` cannot be used to reach WhatsApp.** Node's global `fetch` is undici,
and undici ignores the `agent` option outright — it only understands its own
`dispatcher`. The proxy libraries here produce `http.Agent`s, so a `fetch` call
handed one connects directly while looking entirely correct. Every outbound
request in `whatsapp.js` therefore goes through
[src/lib/agentRequest.js](src/lib/agentRequest.js), which is `node:https` with
the redirect following, deadline and streaming byte cap `fetch` was providing;
`whatsapp.js` keeps the live socket's agent in `activeProxyAgent` and hands it
over via `waMediaAgent()`, which **throws** if a proxy is configured but no
agent exists rather than quietly going direct. This covers avatar downloads,
newsletter media uploads (an authenticated call carrying the account's media
token), the thumbnail probe, and the WhatsApp Web version read from
`web.whatsapp.com/sw.js` before every connect
([src/services/whatsapp/waVersion.js](src/services/whatsapp/waVersion.js)).
That last one replaced `fetchLatestBaileysVersion`, which reads the number
committed to Baileys' GitHub repository: it equals the bundled one, WhatsApp
had retired it, and every connect closed with 405. `postinstall` also runs
`scripts/patch-baileys-version.mjs` after `apply-baileys-patch.mjs`: it
rewrites the bundled version literals in `lib/Defaults/index.js` and
`lib/Utils/generics.js`, never fails the install, and the Dockerfile copies it
before `npm ci`. `connectionProxy.js` avoids `fetch` for the
same reason, and its comment is the older half of this note.

Two things answer "is it *really* using the proxy?", because a settings
readback cannot: `testProxyConnection` reads the public IP twice — through the
proxy and directly — so [client/src/pages/ConnectionProxy.jsx](client/src/pages/ConnectionProxy.jsx)
can show both numbers side by side (equal addresses report as `same-ip`, not as
success); and the worker records the proxy the live socket was *built* with on
`connectionState.proxy`, which the Connections page prints. Note the test uses
`node:https` with the agent, never `fetch` — undici ignores `agent`, so a
fetch-based check would silently measure the direct connection and pass.

`COMMANDS.RECONNECT` (`/session/reconnect`) drops the socket and opens a new
one keeping the pairing — no QR. It exists because `startConnection` returns
the existing socket when one is up, so it cannot apply a changed setting to a
live session; `deleteSession` is the destructive one and is not it.

### Sharing into the app (PWA share target)

The manifest declares a `share_target`, so an installed copy appears in the
OS share sheet. The share arrives as a **cross-origin multipart POST** at
`/share-target`, which is the shape that dictates everything else:

- **A page cannot receive it.** [public/sw.js](public/sw.js) answers the POST
  itself — `request.method === "POST"` is checked *before* the
  `if (request.method !== "GET") return` bail-out, or the handler never runs —
  parks the payload in a Cache Storage bucket of its own
  (`leviro-relay-share-<id>`, records `/__share/meta` and `/__share/file/<i>`)
  and answers `303` to `/share?id=<id>`. Only the id travels in the URL; a
  query string or `data:` URL big enough for a shared video would land the file
  in history, the referrer and every log on the way.
- **It cannot carry a CSRF token.** `app.post("/share-target")` in
  [src/index.js](src/index.js) is mounted ahead of the CSRF middleware, for the
  same reason `/api/media` sits ahead of `internalOnly`. It only ever runs when
  the worker is not yet controlling the page (first launch after install), and
  all it does is redirect to an explanation — accepting the files there would
  upload them to the server before the operator has chosen anything.
- **Nothing is ever sent.** A share is "here is a photo", not "send this to
  someone"; [client/src/pages/Share.jsx](client/src/pages/Share.jsx) offers
  Compose or the Gallery and the recipient is always picked by hand. The
  chooser is skipped only when there is genuinely one destination (text with no
  files can only go to Compose).
- **The limits are the server's own.** `GET /api/upload-limits` publishes
  `config.upload.*`, and [client/src/lib/uploadLimits.js](client/src/lib/uploadLimits.js)
  checks against that rather than a second allowlist that would drift the first
  time an operator edits `ALLOWED_MIME_TYPES`. The manifest's `accept` list is
  the same set spelled out — a wildcard like `image/*` puts the app in the share
  sheet for files the upload endpoint then refuses.
- **The declared type is not evidence.**
  [client/src/lib/fileSignature.js](client/src/lib/fileSignature.js) reads the
  leading bytes; the sniffed type wins where there is one, the declaration
  stands where there is none (text, CSV and JSON have no signature), and a
  container shared by several formats (ZIP for `.docx`, OLE for `.doc`) is not
  treated as a contradiction.
- **Buckets expire.** One hour, swept by the worker on every incoming share and
  by the page on every visit to `/share`, and deleted outright once a
  destination has consumed them — after the files are in Compose's state or the
  gallery upload returned, so a failure can be retried from the same bucket.
  The `activate` sweep, which deletes every stale `leviro-relay-*` cache,
  exempts share buckets: an update landing mid-share must not throw away a file
  the OS just handed over.
- **A login does not lose the share.** The payload is already in Cache Storage;
  `AuthRedirectBridge` carries the destination as `?next=`, sanitised by
  [client/src/lib/nextPath.js](client/src/lib/nextPath.js) so the login page
  cannot become an open redirect, and the id is also kept in `sessionStorage`
  as a second chance.

Web Share Target is Chromium-only. Nothing simulates it elsewhere — Safari and
Firefox simply do not list the app in their share sheets.

### Media: transient uploads vs. the gallery

`uploads/` is scratch space — the queue deletes a message's media once it is delivered. `gallery/` is media the user chose to keep, quota-bounded and outside `uploads/` precisely so no send-path cleanup can reach it. **Sending a gallery item copies the file into `uploads/` and queues the copy**, so the existing delete-after-send behaviour stays correct without a "don't delete this one" flag threaded through the queue, campaign batch and worker. Do not change that to send from the gallery path directly.

### Persistence model

All data is in **MongoDB** via Mongoose models in [src/models/](src/models/). There is no second store and no ORM besides Mongoose: an earlier SQLite layer was removed entirely, and nothing named `DATABASE_PATH`, `sqlite` or `src/database/` should be reintroduced or referenced. Baileys auth keys also live in MongoDB via [src/services/baileys_auth.js](src/services/baileys_auth.js) — do not switch back to the file-based `useMultiFileAuthState`.

**Three collections hold exactly one document**, keyed `default` with a unique
index: `Settings`, `TelegramAccount` and `TelegramUserSession`. All three read
through [getOrCreateSingleton](src/lib/singletonDocument.js), and a new one
must too. Each previously had its own `findOne`-then-`create`, which is a
read-then-write against a uniqueness constraint: two callers arriving before
the document exists both insert and the loser throws `E11000`. That was not
theoretical — `getGalleryLimit` awaits `getSettings()` and `getGalleryUsage()`
in one `Promise.all` and the second reaches `getSettings()` too, so a *single
request* raced itself and `GET /api/gallery/storage/limit` answered 500 on
every fresh installation. The API and the worker booting together do the same
thing to the two documents holding the Telegram bot token and the encrypted
MTProto session. The helper keeps the warm path a plain read — these run on
every notification and every working-hours check — and only upserts when the
document is genuinely absent.

**The WhatsApp session is encrypted at rest.** The `baileysauth` rows are the
paired device: whoever reads them can send and read as the operator with no QR
scan, so a database dump or a backup archive would otherwise be a full account
compromise. Values are AES-256-GCM ciphertext under
[src/lib/waSessionCrypto.js](src/lib/waSessionCrypto.js), keyed by
`WA_SESSION_ENCRYPTION_KEY` and falling back to `SESSION_SECRET`. Two
consequences that are easy to get wrong:

- **A failed decrypt throws.** Every other read failure in that adapter is
  swallowed, because Baileys treats a missing pre-key as "generate another
  one". A wrong key is different in kind: returning `null` would look exactly
  like an unpaired install and show a QR code, hiding a perfectly good session
  behind an unexplained re-pair. `WaSessionDecryptionError` travels to
  `connectionState.authError` and the Connections page names the key.
- **Rows written before encryption are plaintext JSON** and are still read;
  `migratePlaintextRecords()` re-encrypts them on the next connect, so
  upgrading costs no re-pair.

### Configuration

[src/lib/config.js](src/lib/config.js) parses `process.env` through a Zod schema and **fails closed** when it does not validate. Substitution happens only when `NODE_ENV` is explicitly `development` or `test` — an unset `NODE_ENV` exits non-zero rather than guessing, because "not production" was how `admin`/`admin123` and a pair of secrets printed in this repository could end up serving the internet with CORS open.

What a development install gets is **generated**, not known: a random `JWT_SECRET`, `SESSION_SECRET` and admin password written once to `data/.dev-secrets.json` (gitignored, `0600`) and reused on every later boot — they have to be stable, because `SESSION_SECRET` is what the stored Baileys credentials are encrypted under and a fresh one each boot would force a re-pair. The generated password is printed at start-up, and `ensureAdminExists` re-applies it, so the banner is never stale. Anything else the developer *did* set is preserved: the fallback re-parses `process.env` with the missing secrets filled in rather than replacing the whole environment with a literal.

Add new config by extending the Zod schema **and** the exported `config` object — don't read `process.env` ad-hoc elsewhere (Redis/Mongo URIs are the existing exceptions).

### Security middleware order matters

In [src/index.js](src/index.js): helmet → cors → body parsers → cookie-parser → `sanitizeBody()` → CSRF (skipped only for `/api/v1/*`) → audit logging → routes. The `/api/v1/*` surface authenticates with `X-API-Key` (see [src/middleware/apiAuth.js](src/middleware/apiAuth.js)) and bypasses CSRF by design.

**Body limits are two sizes, and the small one is the default.** The global
parser used to accept 50 MB — before authentication, before CSRF and before
any route's own limiter — so an anonymous client could make this process
receive and parse 50 MB of JSON repeatedly and only then be told 401. Media
never travelled that way (uploads are multipart, bounded by multer's own
`limits`), so the global pair is 256 KB and a named list of bulk paths
(`/api/campaign`, `/api/contacts`, `/api/telegram`, `/api/compose`, `/api/v1`)
is mounted ahead of it at 4 MB — enough for a 5,000-recipient campaign, which
is the largest legitimate JSON this app takes. A body over the limit answers
413 by name rather than falling into the generic 500.

### A session can be revoked

A JWT is valid until it expires, so "log out" and "change your password"
reached only the browser that asked — a copy taken beforehand kept working for
the rest of its 24 hours, over REST *and* over the Socket.IO channel that
carries the pairing QR. [src/services/sessionVersion.js](src/services/sessionVersion.js)
is the counter that fixes it: every token carries the generation it was minted
under (`sv`), `requireAuth` and `requireSocketAuth` check it, and bumping the
stored one orphans every earlier token at once. Password change, username
change and `POST /api/auth/logout-all` all bump.

Three things to keep:

- **A token with no `sv` reads as 0**, which is what a fresh `AdminUser` has —
  so upgrading does not sign anybody out, while the first revocation does.
- **The lookup is cached for five seconds**, and the bump drops the entry, so
  revocation is immediate in the process that performed it. Weigh the residual
  staleness against the 24 hours it replaces.
- **An unreachable database is a 503, never a 401.** "We cannot tell" is not
  the same statement as "you are signed out", and the second sends the operator
  to a login page that cannot work either.

The sudo grant carries `sv` too and is compared against `req.user.sv` — no
extra read, because `requireAuth` has already checked that against the store.

### The audit log redacts before it writes

[src/lib/redactSecrets.js](src/lib/redactSecrets.js) is the one decision about
what counts as a secret, applied inside `writeAudit` — the single function
every path into the collection goes through, so `auditAction()` in a controller
is covered by the same rule as the request logger. It matches key names as
**case-insensitive substrings** at any depth, because the old scrubber's list
of exact names two levels deep missed `currentPassword`, `newPassword`,
`botToken`, `clientSecret` and `privateKey` — all of which were written to
MongoDB in the clear and carried into every backup archive. `dto/audit.js`
applies the same module on the way out, for rows written by older code.

Over-redaction is the intended failure mode. Long arrays are summarized as
well: a campaign body carries up to 5,000 recipients and the collection is
capped at 50 MB, so copying one whole would evict a slice of the history.

### An upload is checked against its own bytes

`fileFilter` can only test `file.mimetype`, and that is a header the *client*
wrote — `curl -F "media=@shell.html;type=image/png"` satisfies it. So the
allowlist alone answered a question nobody was asking.
[src/lib/fileSignature.js](src/lib/fileSignature.js) is the other half, run by
`handleUploadErrors` after multer has written the file; it mirrors the rules
[client/src/lib/fileSignature.js](client/src/lib/fileSignature.js) already
needed for the share target, with the server authoritative.

`verifyContent` defaults to **on**, so a new mount inherits it. The two
spreadsheet imports turn it off: their allowlist is by extension because
Windows sends `application/vnd.ms-excel` for a plain `.csv`, a CSV has no
signature to check, and the parser they feed is the real validation. A
container signature (ZIP for `.docx`, OLE for `.doc`) is not a contradiction;
a *missing* signature for a format that has one is.

### Health is three answers, not one

[src/services/health.js](src/services/health.js) and
[src/routes/health.js](src/routes/health.js). The Docker check used to request
`/` — the SPA's static shell, served off disk with no MongoDB, no Redis and no
worker — so a container whose database had gone away reported healthy while
every request 500'd, and the worker's check was `disable: true`.

`/health/live` checks nothing external (a liveness failure means restart me,
and restarting cannot fix someone else's database). `/health/ready` pings Mongo
and Redis. `/health/worker` reads a heartbeat the worker writes to Redis every
15 seconds — separate, because the API is genuinely fine without a worker and
pulling the dashboard out of the load balancer would hide the one screen
showing the problem. WhatsApp's own connection is in none of them: it drops for
reasons outside the operator's control and reconnects by itself.

Unauthenticated, so the payload is booleans — never a connection string, a
driver message or a version.

### Guardrails skill

`.claude/skills/web-stack-guardrails/` holds the correctness/security reference
for this stack (Node/Express, Mongoose, BullMQ, React, bots, deployment). Read
`SKILL.md` — it is a router — then the one or two files under `references/`
matching the layer being changed. `security.md` and `ui-a11y-rtl.md` are
cross-cutting and worth checking even for work that looks purely backend or
purely visual.

Rules are tagged `[MUST]` / `[SHOULD]` / `[CONTEXTUAL]` / `[AVOID]`; only
`[MUST]` is non-negotiable. Where this file and the skill disagree, this file
wins — it describes what the repo actually does.

Things the last audit against it established, so they don't get re-litigated:

- **The Socket.IO handshake is authenticated** ([src/middleware/socketAuth.js](src/middleware/socketAuth.js)).
  It has to be: `io.emit()` re-broadcasts every worker event, including
  `wa:qr`, and anyone holding that QR can pair their own device to the
  operator's WhatsApp account. Origin is enforced in `allowRequest`, not
  `cors` — `cors` only covers long-polling, and browsers don't apply CORS to
  WebSocket connections at all.
- **`sendError` redacts internal error text in production**
  ([src/lib/responseHelpers.js](src/lib/responseHelpers.js)) by matching on
  content, since controllers pass `err.message` through as a string and
  nothing else distinguishes a driver message from deliberate copy.
- **Every outbound `fetch` carries a timeout.** Inside a queue handler an
  unbounded await means BullMQ declares the job stalled and runs it twice.
- **Inbound message deduplication is not implemented, and doesn't need to be**:
  `messages.upsert` only logs, and mirroring is triggered from the send paths.
  Adding an inbound handler would make dedup a requirement.

### Tests: four layers, and what each one alone can catch

Jest runs with ESM enabled via `node --experimental-vm-modules`, as **three
projects** ([jest.config.js](jest.config.js)) plus a Playwright suite. They are
separated because a single flat config has one `testEnvironment` and one
`transform`, so the settings that let a Node service be tested are exactly the
ones that stop a React component from rendering — which is why this repository
had 763 backend tests and not one component test.

- **unit** (`tests/*.test.js`) — Node, no transform, boundaries mocked.
- **integration** (`tests/integration/`) — a real `mongod` (via
  `mongodb-memory-server`) and a real `redis-server`, each on a kernel-assigned
  port. The only place an index, an aggregation or a BullMQ job id meets the
  real thing; a hand-written fake agrees with whatever the code does, which is
  precisely why it cannot falsify it.
- **client** (`client/tests/*.test.jsx`) — jsdom + Testing Library.
- **e2e** (`e2e/*.spec.js`) — Chromium against the real server.

Six things that are easy to get wrong in this arrangement:

- **`extensionsToTreatAsEsm: [".jsx"]`.** `"type": "module"` only covers `.js`;
  without it every component is parsed as CommonJS and fails on its first
  `import`.
- **A provider that imports `lib/api.js` cannot live in
  `renderWithProviders`.** A static import there loads the module before a
  test's `jest.unstable_mockModule` has run, so that provider binds to the
  *real* `api` while everything else gets the double — which surfaces as a
  password prompt whose submit goes nowhere, not as a mocking error. That is
  why `PasswordGateProvider` is wrapped around the `ui` by the pages that need
  it (see `client/tests/ApiAccess.test.jsx`) rather than added to the shared
  renderer.
- **An E2E spec that revokes the session has to restore it.** Playwright runs
  files alphabetically against one server, and `credentials.spec.js` signs
  every session out on purpose — so it signs back in and rewrites
  `STORAGE_STATE` in a `finally`. Without that, every spec sorting after it
  fails on a locator and reads as twenty broken features. For the same reason
  no spec asserts an absolute count of rows on a page other specs also write
  to.
- **RTL's auto-cleanup does not register under ESM**, so
  `client/tests/setup.jsx` calls `cleanup()` in an explicit `afterEach` —
  without it every test renders into the previous test's DOM.
- **A fresh supertest agent per test.** One agent for a whole file carries the
  previous test's session cookie into the next, and "a forged token is refused"
  then passes on the *valid* cookie still in the jar.
- **`internalOnly` wants `X-Requested-With: leviro-relay-spa`** — not the
  conventional `XMLHttpRequest` — and answers **404**, not 403.

**Nothing may touch real data.** `tests/integration/setup.js` points
`DATA_ROOT` at a temporary directory and removes it afterwards, both service
layers start their own instances, and the E2E server uses an ephemeral
MongoDB, a private Redis and its own `DATA_ROOT`.

**No WhatsApp account, ever.** Baileys is replaced at the module boundary with
a socket that records what it was asked to send, so
[tests/whatsappSenders.test.js](tests/whatsappSenders.test.js) asserts the
actual payload — the `mimetype`, the `ptt`, the `fileName`, the album's parent
key. That suite exists specifically so the newsletter path's
`generateThumbnail`/`getAudioDuration` cannot be swapped for this repository's
identically-named look-alikes: both are mocked separately, because the swap
produces no error, just a clip that arrives showing 0:00.

Two suites are worth knowing about by name.
[tests/integration/messageWorker.test.js](tests/integration/messageWorker.test.js)
runs a message from `queue.add` to the bytes handed to WhatsApp with only
Baileys doubled — doubling `services/whatsapp.js` instead would skip the
connection check, the job-name-to-sender mapping, the rich-text rendering and
the status write-back, which is most of what the processor is. And
[tests/richTextParity.test.js](tests/richTextParity.test.js) compares the
editor's copy of the rich-text rules against the server's on the same inputs:
when those drift, the operator reads a preview that looks right and the
recipient gets something else, with no error anywhere.

**The login limiter is real in tests and is not reset.** It counts against
`(ip, username)` and every request in a suite comes from the same address, so
each test gets its own operator name and the E2E suite signs in once and reuses
the session. Resetting it would mean testing against a wall production does not
have.

[tests/setup.js](tests/setup.js) sets `NODE_ENV=test`, dummy secrets and
`LOG_LEVEL=fatal` before any module loads — do not import app code at the top
of a test file in a way that triggers config validation before setup runs.

**`npm test` must exit on its own.** It did not: the shared ioredis client in
[src/config/redis.js](src/config/redis.js) connected eagerly and retried a
refused connection for ever, so every suite passed and then Jest sat there
holding an open handle — and the ECONNREFUSED lines buried anything real in
the output. Under `NODE_ENV=test` that client is lazy (a suite that never
speaks to Redis opens no socket) and gives up immediately, which is also the
degrade-to-memory path `middleware/rateLimitStore.js` documents.

Two rules that follow, and one they explain:

- **No `--forceExit`.** It hides exactly the workers, sockets and timers a
  leaking test left behind. `.github/workflows/ci.yml` runs
  `npm test -- --runInBand` bare, and that is the gate.
- **Anything fire-and-forget needs mocking.** `sendError` and `res.apiError`
  report 5xx through `services/notifications.js` without awaiting it, so a
  test that provokes one has to stub that module or the write lands after
  teardown — see [tests/responseHelpers.test.js](tests/responseHelpers.test.js).
- `src/lib/config.js` **throws** rather than calling `process.exit` when
  `NODE_ENV=test`: a config module that kills the process takes the Jest
  worker with it and reports as an unexplained crash.
